import { Op, QueryTypes, Transaction } from 'sequelize';
import { sequelize } from '../config/database.config';
import { InventoryMovementType, InventoryOriginType } from '../enums/inventory-movement.enum';
import { ProductType } from '../enums/product-type.enum';
import { AuthUser } from '../interfaces/auth-user.interface';
import { Category, InventoryMovement, Local, Product, ProductRecipeItem, PurchaseDetail, SaleDetail, Stock, Supplier } from '../models';
import { HttpError } from '../utils/http-error.util';
import { normalizeText } from '../utils/string.util';
import { getTenantScope } from '../utils/tenant-scope.util';

interface ProductInput {
  localId: string;
  categoryId?: string;
  supplierId?: string;
  name: string;
  sku?: string;
  description?: string;
  unit: string;
  salePrice: number;
  initialQuantity: number;
  minimumQuantity?: number;
  currentQuantity?: number;
  productType: ProductType;
  recipeItems?: ProductRecipeInput[];
}

interface ProductRecipeInput {
  ingredientProductId: string;
  quantity: number;
}

interface CategoryInput {
  localId: string;
  name: string;
}

interface SupplierInput {
  businessName: string;
  taxId?: string;
  email?: string;
  phone?: string;
  address?: string;
}

export class CatalogService {
  async listProducts(user: AuthUser) {
    const scope = getTenantScope(user);
    const products = await Product.findAll({
      where: {
        companyId: scope.companyId,
        localId: { [Op.not]: null },
      },
      paranoid: false,
      include: [
        { model: Category },
        { model: Supplier, required: false },
        { association: 'stocks', where: { localId: user.localId }, required: false },
      ],
      order: [['name', 'ASC']],
    });
    if (!products.length) return products;
    const deletionEligibility = await sequelize.query<{ id: string; can_delete: boolean }>(
      `SELECT p.id,
        NOT (
          EXISTS (SELECT 1 FROM sale_detail d WHERE d.product_id = p.id)
          OR EXISTS (SELECT 1 FROM purchase_detail d WHERE d.product_id = p.id)
          OR EXISTS (SELECT 1 FROM inventory_movement m WHERE m.product_id = p.id)
          OR EXISTS (SELECT 1 FROM product_recipe_item r WHERE r.company_id = p.company_id AND (r.product_id = p.id OR r.ingredient_product_id = p.id))
          OR EXISTS (SELECT 1 FROM stock s WHERE s.product_id = p.id AND s.current_quantity <> 0)
        ) AS can_delete
      FROM product p
      WHERE p.company_id = $1 AND p.id = ANY($2::uuid[])`,
      { bind: [scope.companyId, products.map((product) => product.id)], type: QueryTypes.SELECT },
    );
    const canDeleteById = new Map(deletionEligibility.map((row) => [row.id, row.can_delete]));
    for (const product of products) product.canBePermanentlyDeleted = canDeleteById.get(product.id) ?? false;
    return products;
  }

  async listProductCategories(user: AuthUser) {
    const scope = getTenantScope(user);
    return Category.findAll({
      where: { companyId: scope.companyId, localId: { [Op.not]: null } },
      include: [{ model: Local, attributes: ['id', 'name'] }],
      order: [['name', 'ASC']],
    });
  }

  async listCategories(user: AuthUser) {
    const scope = getTenantScope(user);
    return Category.findAll({
      where: {
        companyId: scope.companyId,
        localId: scope.localId ?? { [Op.not]: null },
      },
      include: [{ model: Local, attributes: ['id', 'name'] }],
      order: [['name', 'ASC']],
    });
  }

  async listSuppliers(user: AuthUser) {
    const scope = getTenantScope(user);
    return Supplier.findAll({
      where: { companyId: scope.companyId },
      order: [['businessName', 'ASC']],
    });
  }

  async listActiveSuppliers(user: AuthUser) {
    const scope = getTenantScope(user);
    return Supplier.findAll({
      where: { companyId: scope.companyId, isActive: true },
      order: [['businessName', 'ASC']],
    });
  }

  async listBranches(user: AuthUser) {
    const scope = getTenantScope(user);
    return Local.findAll({
      where: {
        companyId: scope.companyId,
        isActive: true,
        ...(scope.localId ? { id: scope.localId } : {}),
      },
      order: [['name', 'ASC']],
    });
  }

  async getPurchaseFormData(user: AuthUser) {
    const scope = getTenantScope(user);
    if (!user.localId) throw new HttpError(403, 'La cuenta no tiene una sucursal asignada para registrar compras.');
    const [suppliers, products] = await Promise.all([
      Supplier.findAll({ where: { companyId: scope.companyId, isActive: true }, order: [['businessName', 'ASC']] }),
      Product.findAll({
        where: { companyId: scope.companyId, localId: user.localId, isActive: true },
        include: [
          { model: Supplier, where: { companyId: scope.companyId, isActive: true }, required: true },
          { association: 'stocks', where: { localId: user.localId }, required: false },
        ],
        order: [['name', 'ASC']],
      }),
    ]);
    return { suppliers, products };
  }

  async listRawMaterials(user: AuthUser) {
    const scope = getTenantScope(user);
    return Product.findAll({
      where: { companyId: scope.companyId, localId: { [Op.not]: null }, isActive: true, productType: ProductType.RAW_MATERIAL },
      include: [{ model: Local, attributes: ['id', 'name'] }],
      order: [['name', 'ASC']],
    });
  }

  async createCategory(user: AuthUser, payload: CategoryInput) {
    const scope = getTenantScope(user);
    const local = await this.findLocal(payload.localId, scope.companyId, scope.localId);
    const name = payload.name.trim();
    const nameNormalized = normalizeText(name);
    await this.ensureCategoryNameAvailable(nameNormalized, local.id);
    return Category.create({
      companyId: scope.companyId,
      localId: local.id,
      name,
      nameNormalized,
      isActive: true,
    });
  }

  async updateCategory(user: AuthUser, categoryId: string, payload: CategoryInput) {
    const scope = getTenantScope(user);
    const category = await Category.findOne({
      where: {
        id: categoryId,
        companyId: scope.companyId,
        ...(scope.localId ? { localId: scope.localId } : {}),
      },
    });
    if (!category) throw new HttpError(404, 'Categoría no encontrada.');
    const local = await this.findLocal(payload.localId, scope.companyId, scope.localId);
    if (local.id !== category.localId) {
      const productCount = await Product.count({ where: { categoryId: category.id } });
      if (productCount > 0) throw new HttpError(409, 'No se puede mover una categoría que ya tiene productos asociados.');
    }
    const name = payload.name.trim();
    const nameNormalized = normalizeText(name);
    await this.ensureCategoryNameAvailable(nameNormalized, local.id, category.id);
    category.localId = local.id;
    category.name = name;
    category.nameNormalized = nameNormalized;
    await category.save();
    return category;
  }

  async setCategoryActive(user: AuthUser, categoryId: string, isActive: boolean) {
    const scope = getTenantScope(user);
    const category = await Category.findOne({
      where: {
        id: categoryId,
        companyId: scope.companyId,
        ...(scope.localId ? { localId: scope.localId } : {}),
      },
    });
    if (!category) throw new HttpError(404, 'Categoría no encontrada.');
    if (isActive) {
      if (!category.localId) throw new HttpError(409, 'No se puede reactivar una categoría sin sucursal asignada.');
      await this.ensureCategoryNameAvailable(category.nameNormalized, category.localId, category.id);
    } else {
      const products = await Product.count({ where: { categoryId: category.id, isActive: true } });
      if (products > 0) throw new HttpError(409, 'No se puede desactivar una categoría con productos activos.');
    }
    category.isActive = isActive;
    await category.save();
  }

  async createProduct(user: AuthUser, payload: ProductInput) {
    const scope = getTenantScope(user);
    this.validateProductInput(payload);
    const local = await this.findLocal(payload.localId, scope.companyId, scope.localId);
    return sequelize.transaction(async (transaction) => {
      const isRawMaterial = payload.productType === ProductType.RAW_MATERIAL;
      if (isRawMaterial) await this.ensureProductSupplier(payload.supplierId || '', scope.companyId, transaction);
      const category = isRawMaterial
        ? await this.ensureRawMaterialCategory(scope.companyId, local.id, transaction)
        : null;
      await this.ensureProductNameAvailable(normalizeText(payload.name), scope.companyId, transaction);
      if (payload.sku?.trim()) await this.ensureProductSkuAvailable(payload.sku.trim(), scope.companyId, transaction);

      const product = await Product.create(
        {
          companyId: scope.companyId,
          localId: local.id,
          categoryId: category?.id ?? null,
          supplierId: isRawMaterial ? payload.supplierId! : null,
          name: payload.name.trim(),
          nameNormalized: normalizeText(payload.name),
          sku: payload.sku?.trim() || null,
          description: payload.description?.trim() || null,
          unit: payload.unit.trim(),
          productType: payload.productType,
          salePrice: payload.salePrice,
          isActive: true,
        },
        { transaction },
      );
      await this.replaceProductRecipe(scope.companyId, product, payload, transaction);
      const stock = await Stock.create(
        {
          productId: product.id,
          localId: local.id,
          currentQuantity: 0,
          minimumQuantity: payload.minimumQuantity ?? 0,
          maximumQuantity: null,
        },
        { transaction },
      );
      if (payload.initialQuantity > 0) {
        stock.currentQuantity = payload.initialQuantity;
        stock.lastMovementAt = new Date();
        await stock.save({ transaction });
        await InventoryMovement.create(
          {
            productId: product.id,
            stockId: stock.id,
            createdByUserId: user.id,
            movementType: InventoryMovementType.AJUSTE,
            originType: InventoryOriginType.AJUSTE_MANUAL,
            originId: product.id,
            quantity: payload.initialQuantity,
            previousQuantity: 0,
            newQuantity: payload.initialQuantity,
            movementDate: new Date(),
            notes: 'Stock inicial al crear el producto',
          },
          { transaction },
        );
      }
      return product;
    });
  }

  async updateProduct(user: AuthUser, productId: string, payload: ProductInput) {
    const scope = getTenantScope(user);
    const local = await this.findLocal(payload.localId, scope.companyId, scope.localId);
    this.validateProductInput(payload);

    return sequelize.transaction(async (transaction) => {
      const product = await Product.findOne({
        where: {
          id: productId,
          companyId: scope.companyId,
          localId: { [Op.not]: null },
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw new HttpError(404, 'Producto no encontrado en la empresa.');
      const isRawMaterial = payload.productType === ProductType.RAW_MATERIAL;
      if (isRawMaterial) await this.ensureProductSupplier(payload.supplierId || '', scope.companyId, transaction);
      if (product.unit !== payload.unit) {
        const [sales, purchases, movements, recipes, nonEmptyStock] = await Promise.all([
          SaleDetail.count({ where: { productId }, transaction }),
          PurchaseDetail.count({ where: { productId }, transaction }),
          InventoryMovement.count({ where: { productId }, transaction }),
          ProductRecipeItem.count({ where: { companyId: scope.companyId, [Op.or]: [{ productId }, { ingredientProductId: productId }] }, transaction }),
          Stock.count({ where: { productId, currentQuantity: { [Op.ne]: 0 } }, transaction }),
        ]);
        if (sales || purchases || movements || recipes || nonEmptyStock) {
          throw new HttpError(409, 'No se puede cambiar la unidad porque el producto ya tiene stock o historial.');
        }
      }
      const category = isRawMaterial
        ? await this.ensureRawMaterialCategory(scope.companyId, local.id, transaction)
        : null;

      await this.ensureProductNameAvailable(normalizeText(payload.name), scope.companyId, transaction, product.id);
      if (payload.sku?.trim()) {
        await this.ensureProductSkuAvailable(payload.sku.trim(), scope.companyId, transaction, product.id);
      }

      product.categoryId = category?.id ?? null;
      product.supplierId = isRawMaterial ? payload.supplierId! : null;
      product.name = payload.name.trim();
      product.nameNormalized = normalizeText(payload.name);
      product.sku = payload.sku?.trim() || null;
      product.description = payload.description?.trim() || null;
      product.unit = payload.unit.trim();
      product.productType = payload.productType;
      product.salePrice = payload.salePrice;
      await product.save({ transaction });
      await this.replaceProductRecipe(scope.companyId, product, payload, transaction);

      if (payload.currentQuantity !== undefined) {
        let stock = await Stock.findOne({
          where: { productId: product.id, localId: local.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!stock) {
          stock = await Stock.create(
            { productId: product.id, localId: local.id, currentQuantity: 0, minimumQuantity: 0, maximumQuantity: null },
            { transaction },
          );
        }
        const previousQuantity = Number(stock.currentQuantity);
        const newQuantity = payload.currentQuantity;
        if (newQuantity !== previousQuantity) {
          stock.currentQuantity = newQuantity;
          stock.lastMovementAt = new Date();
          await stock.save({ transaction });
          await InventoryMovement.create(
            {
              productId: product.id,
              stockId: stock.id,
              createdByUserId: user.id,
              movementType: InventoryMovementType.AJUSTE,
              originType: InventoryOriginType.AJUSTE_MANUAL,
              originId: product.id,
              quantity: Number(Math.abs(newQuantity - previousQuantity).toFixed(3)),
              previousQuantity,
              newQuantity,
              movementDate: new Date(),
              notes: 'Ajuste manual de stock desde el catálogo',
            },
            { transaction },
          );
        }
      }
      return product;
    });
  }

  async deactivateProduct(user: AuthUser, productId: string) {
    const product = await this.findProductForUser(user, productId);
    product.isActive = false;
    await product.save();
  }

  async reactivateProduct(user: AuthUser, productId: string) {
    const scope = getTenantScope(user);
    const product = await this.findProductForUser(user, productId);
    if (!product.localId) throw new HttpError(409, 'No se puede reactivar un producto sin sucursal asignada.');
    if (product.productType === ProductType.RAW_MATERIAL) {
      const [category, supplier] = await Promise.all([
        Category.findOne({ where: { id: product.categoryId, companyId: product.companyId, localId: { [Op.not]: null }, isActive: true } }),
        Supplier.findOne({ where: { id: product.supplierId, companyId: product.companyId, isActive: true } }),
      ]);
      if (!category) throw new HttpError(409, 'Activa primero la categoría asociada al insumo.');
      if (!supplier) throw new HttpError(409, 'Asigna un proveedor activo antes de reactivar este insumo.');
    }
    await this.ensureProductNameAvailable(product.nameNormalized, scope.companyId, undefined, product.id);
    if (product.sku) await this.ensureProductSkuAvailable(product.sku, scope.companyId, undefined, product.id);
    await product.restore();
    product.isActive = true;
    await product.save();
  }

  async getProductRecipe(user: AuthUser, productId: string) {
    const scope = getTenantScope(user);
    const product = await Product.findOne({
      where: { id: productId, companyId: scope.companyId, localId: { [Op.not]: null } },
      paranoid: false,
    });
    if (!product) throw new HttpError(404, 'Producto no encontrado.');
    if (product.productType !== ProductType.PRODUCT) throw new HttpError(409, 'Las materias primas no tienen una receta de venta.');

    const recipeItems = await ProductRecipeItem.findAll({
      where: { companyId: scope.companyId, productId },
      include: [{ model: Product, as: 'ingredient', attributes: ['id', 'name', 'unit', 'isActive'], required: false }],
      order: [['createdAt', 'ASC']],
    });
    const activeProducts = await Product.findAll({
      where: { companyId: scope.companyId, localId: { [Op.not]: null }, isActive: true, productType: ProductType.RAW_MATERIAL, id: { [Op.ne]: productId } },
      order: [['name', 'ASC']],
    });
    return { product, recipeItems, availableIngredients: activeProducts };
  }

  async saveProductRecipeItem(user: AuthUser, productId: string, payload: ProductRecipeInput): Promise<void> {
    const scope = getTenantScope(user);
    if (!Number.isFinite(payload.quantity) || payload.quantity <= 0 || Number(payload.quantity.toFixed(3)) !== payload.quantity) {
      throw new HttpError(400, 'La cantidad por producto vendido debe ser mayor que cero y tener hasta tres decimales.');
    }

    await sequelize.transaction(async (transaction) => {
      const product = await Product.findOne({
        where: { id: productId, companyId: scope.companyId, localId: { [Op.not]: null }, isActive: true },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw new HttpError(404, 'Activa el producto antes de configurar su receta.');
      if (product.productType !== ProductType.PRODUCT) throw new HttpError(409, 'Solo los productos para vender pueden tener una receta.');
      if (product.id === payload.ingredientProductId) throw new HttpError(400, 'Un producto no puede ser ingrediente de sí mismo.');
      if (await ProductRecipeItem.count({
        where: { companyId: scope.companyId, ingredientProductId: product.id },
        transaction,
      })) {
        throw new HttpError(409, 'Este producto ya se usa como materia prima y no puede tener su propia receta.');
      }

      const ingredient = await Product.findOne({
        where: { id: payload.ingredientProductId, companyId: scope.companyId, localId: { [Op.not]: null }, isActive: true },
        transaction,
      });
      if (!ingredient || ingredient.productType !== ProductType.RAW_MATERIAL) throw new HttpError(404, 'Elige una materia prima activa de esta empresa.');

      const [recipeItem, created] = await ProductRecipeItem.findOrCreate({
        where: { companyId: scope.companyId, productId: product.id, ingredientProductId: ingredient.id },
        defaults: {
          companyId: scope.companyId,
          productId: product.id,
          ingredientProductId: ingredient.id,
          quantity: payload.quantity,
        },
        transaction,
      });
      if (!created) {
        recipeItem.quantity = payload.quantity;
        await recipeItem.save({ transaction });
      }
    });
  }

  async removeProductRecipeItem(user: AuthUser, productId: string, ingredientProductId: string): Promise<void> {
    const scope = getTenantScope(user);
    const item = await ProductRecipeItem.findOne({ where: { companyId: scope.companyId, productId, ingredientProductId } });
    if (!item) throw new HttpError(404, 'La materia prima no está en la receta.');
    await item.destroy();
  }

  async permanentlyDeleteProduct(user: AuthUser, productId: string) {
    await sequelize.transaction(async (transaction) => {
      const scope = getTenantScope(user);
      const product = await Product.findOne({
        where: {
          id: productId,
          companyId: scope.companyId,
          localId: { [Op.not]: null },
        },
        paranoid: false,
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw new HttpError(404, 'Producto no encontrado.');
      if (!product.localId) throw new HttpError(409, 'No se puede borrar un producto histórico sin sucursal asignada.');
      const [sales, purchases, movements, recipeReferences, stocks] = await Promise.all([
        SaleDetail.count({ where: { productId }, transaction }),
        PurchaseDetail.count({ where: { productId }, transaction }),
        InventoryMovement.count({ where: { productId }, transaction }),
        ProductRecipeItem.count({
          where: { companyId: scope.companyId, [Op.or]: [{ productId }, { ingredientProductId: productId }] },
          transaction,
        }),
        Stock.findAll({
          where: { productId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        }),
      ]);
      if (
        sales ||
        purchases ||
        movements ||
        recipeReferences ||
        stocks.some(
          (stock) => Number(stock.currentQuantity) !== 0,
        )
      ) {
        throw new HttpError(
          409,
          'No se puede borrar definitivamente: el producto tiene ventas, compras, movimientos o stock. Desactívalo para conservar el historial.',
        );
      }
      for (const stock of stocks) await stock.destroy({ transaction });
      await product.destroy({ force: true, transaction });
    });
  }

  async createSupplier(user: AuthUser, payload: SupplierInput) {
    const scope = getTenantScope(user);
    const businessName = payload.businessName.trim();
    if (!businessName) throw new HttpError(400, 'El nombre del proveedor es obligatorio.');
    const businessNameNormalized = normalizeText(businessName);
    const existing = await Supplier.findOne({ where: { companyId: scope.companyId, businessNameNormalized } });
    if (existing) throw new HttpError(409, 'businessName|Ya existe un proveedor con ese nombre en la empresa.');
    if (payload.taxId?.trim()) {
      const taxIdExists = await Supplier.findOne({ where: { companyId: scope.companyId, taxId: payload.taxId.trim() } });
      if (taxIdExists) throw new HttpError(409, 'taxId|Ya existe un proveedor con ese identificador fiscal en la empresa.');
    }
    await this.ensureSupplierContactsAvailable(scope.companyId, payload);
    return Supplier.create({
      companyId: scope.companyId,
      businessName,
      businessNameNormalized,
      taxId: payload.taxId?.trim() || null,
      email: payload.email?.trim().toLowerCase() || null,
      phone: payload.phone?.trim() || null,
      address: payload.address?.trim() || null,
      isActive: true,
    });
  }

  async updateSupplier(user: AuthUser, supplierId: string, payload: SupplierInput) {
    const scope = getTenantScope(user);
    const supplier = await Supplier.findOne({ where: { id: supplierId, companyId: scope.companyId } });
    if (!supplier) throw new HttpError(404, 'Proveedor no encontrado.');
    const businessName = payload.businessName.trim();
    if (!businessName) throw new HttpError(400, 'El nombre del proveedor es obligatorio.');
    const businessNameNormalized = normalizeText(businessName);
    const duplicate = await Supplier.findOne({
      where: { companyId: scope.companyId, businessNameNormalized, id: { [Op.ne]: supplier.id } },
    });
    if (duplicate) throw new HttpError(409, 'businessName|Ya existe un proveedor con ese nombre en la empresa.');
    if (payload.taxId?.trim()) {
      const taxIdExists = await Supplier.findOne({
        where: { companyId: scope.companyId, taxId: payload.taxId.trim(), id: { [Op.ne]: supplier.id } },
      });
      if (taxIdExists) throw new HttpError(409, 'taxId|Ya existe un proveedor con ese identificador fiscal en la empresa.');
    }
    await this.ensureSupplierContactsAvailable(scope.companyId, payload, supplier.id);
    supplier.businessName = businessName;
    supplier.businessNameNormalized = businessNameNormalized;
    supplier.taxId = payload.taxId?.trim() || null;
    supplier.email = payload.email?.trim().toLowerCase() || null;
    supplier.phone = payload.phone?.trim() || null;
    supplier.address = payload.address?.trim() || null;
    await supplier.save();
    return supplier;
  }

  private async ensureSupplierContactsAvailable(companyId: string, payload: SupplierInput, excludeId?: string): Promise<void> {
    const fields: Array<[keyof Pick<SupplierInput, 'email' | 'phone' | 'address'>, string]> = [
      ['email', 'correo electrónico'], ['phone', 'teléfono'], ['address', 'dirección'],
    ];
    for (const [field, label] of fields) {
      const value = payload[field]?.trim();
      if (!value) continue;
      const duplicate = await Supplier.findOne({
        where: {
          companyId,
          [field]: { [Op.iLike]: value },
          ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}),
        },
      });
      if (duplicate) throw new HttpError(409, `${field}|Ya existe un proveedor con ese ${label} en la empresa.`);
    }
  }

  async setSupplierActive(user: AuthUser, supplierId: string, isActive: boolean) {
    const scope = getTenantScope(user);
    const supplier = await Supplier.findOne({ where: { id: supplierId, companyId: scope.companyId } });
    if (!supplier) throw new HttpError(404, 'Proveedor no encontrado.');
    supplier.isActive = isActive;
    await supplier.save();
  }

  private async findProductForUser(user: AuthUser, productId: string) {
    const scope = getTenantScope(user);
    const product = await Product.findOne({
      where: {
        id: productId,
        companyId: scope.companyId,
        localId: { [Op.not]: null },
      },
      paranoid: false,
    });
    if (!product) throw new HttpError(404, 'Producto no encontrado.');
    return product;
  }

  private async findLocal(localId: string, companyId: string, restrictedLocalId: string | null) {
    const local = await Local.findOne({
      where: { id: localId, companyId, isActive: true, ...(restrictedLocalId ? { id: restrictedLocalId } : {}) },
    });
    if (!local) throw new HttpError(403, 'La sucursal no pertenece a la empresa activa o no tienes acceso.');
    return local;
  }

  private validateProductInput(payload: ProductInput) {
    if (!payload.name.trim() || !payload.unit.trim()) throw new HttpError(400, 'Nombre y unidad son obligatorios.');
    if (payload.productType === ProductType.RAW_MATERIAL && !payload.supplierId) throw new HttpError(400, 'Selecciona un proveedor para el insumo.');
    if (!['unidad', 'peso', 'volumen'].includes(payload.unit)) throw new HttpError(400, 'Selecciona Unidad, Peso o Volumen.');
    if (!Object.values(ProductType).includes(payload.productType)) throw new HttpError(400, 'Selecciona si es producto o materia prima.');
    if (!Number.isFinite(payload.salePrice) || payload.salePrice < 0) throw new HttpError(400, 'El precio de venta no es válido.');
    if (!Number.isFinite(payload.initialQuantity) || payload.initialQuantity < 0) {
      throw new HttpError(400, 'El stock inicial no puede ser negativo.');
    }
    if (
      payload.minimumQuantity !== undefined &&
      (!Number.isFinite(payload.minimumQuantity) || payload.minimumQuantity < 0 || Number(payload.minimumQuantity.toFixed(3)) !== payload.minimumQuantity)
    ) {
      throw new HttpError(400, 'El stock mínimo debe ser mayor o igual a cero y tener hasta tres decimales.');
    }
    if (
      payload.currentQuantity !== undefined &&
      (!Number.isFinite(payload.currentQuantity) || payload.currentQuantity < 0)
    ) {
      throw new HttpError(400, 'El stock no puede ser negativo.');
    }
  }

  private async ensureProductSupplier(supplierId: string, companyId: string, transaction?: Transaction): Promise<void> {
    const supplier = await Supplier.findOne({ where: { id: supplierId, companyId, isActive: true }, transaction });
    if (!supplier) throw new HttpError(400, 'Selecciona un proveedor activo de esta empresa.');
  }

  private async ensureRawMaterialCategory(companyId: string, localId: string, transaction: Transaction): Promise<Category> {
    const [category] = await Category.findOrCreate({
      where: { companyId, localId, nameNormalized: 'INSUMOS' },
      defaults: { companyId, localId, name: 'Insumos', nameNormalized: 'INSUMOS', isActive: true },
      paranoid: false,
      transaction,
    });
    if (category.getDataValue('deletedAt')) await category.restore({ transaction });
    if (!category.isActive) {
      category.isActive = true;
      await category.save({ transaction });
    }
    return category;
  }

  private async replaceProductRecipe(companyId: string, product: Product, payload: ProductInput, transaction: Transaction): Promise<void> {
    const existingIngredientUse = await ProductRecipeItem.count({
      where: { companyId, ingredientProductId: product.id }, transaction,
    });
    if (payload.productType === ProductType.PRODUCT && existingIngredientUse) {
      throw new HttpError(409, 'Este artículo ya se usa como materia prima. No puede cambiarse a producto de venta.');
    }

    if (payload.productType === ProductType.PRODUCT && payload.recipeItems === undefined) return;
    const recipeItems = payload.productType === ProductType.PRODUCT ? (payload.recipeItems ?? []) : [];
    const ingredientIds = recipeItems.map((item) => item.ingredientProductId);
    if (new Set(ingredientIds).size !== ingredientIds.length) {
      throw new HttpError(400, 'No repitas una misma materia prima en la receta.');
    }
    for (const item of recipeItems) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || Number(item.quantity.toFixed(3)) !== item.quantity) {
        throw new HttpError(400, 'Cada cantidad de la receta debe ser mayor que cero y tener hasta tres decimales.');
      }
    }
    if (ingredientIds.length) {
      const ingredients = await Product.findAll({
        where: {
          id: { [Op.in]: ingredientIds }, companyId, localId: { [Op.not]: null },
          isActive: true, productType: ProductType.RAW_MATERIAL,
        },
        transaction,
      });
      if (ingredients.length !== ingredientIds.length || ingredientIds.includes(product.id)) {
        throw new HttpError(400, 'Selecciona materias primas activas de esta empresa, sin repetir el producto que estás creando.');
      }
    }

    await ProductRecipeItem.destroy({ where: { companyId, productId: product.id }, transaction });
    if (recipeItems.length) {
      await ProductRecipeItem.bulkCreate(recipeItems.map((item) => ({
        companyId, productId: product.id, ingredientProductId: item.ingredientProductId, quantity: item.quantity,
      })), { transaction });
    }
  }

  private async ensureCategoryNameAvailable(nameNormalized: string, localId: string, excludeId?: string) {
    const category = await Category.findOne({
      where: { localId, nameNormalized, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) },
      paranoid: false,
    });
    if (category) throw new HttpError(409, 'Ya existe una categoría con ese nombre en la sucursal.');
  }

  private async ensureProductNameAvailable(
    nameNormalized: string,
    companyId: string,
    transaction?: Transaction,
    excludeId?: string,
  ) {
    const product = await Product.findOne({
      where: { companyId, localId: { [Op.not]: null }, nameNormalized, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) },
      transaction,
      paranoid: false,
    });
    if (product) throw new HttpError(409, 'Ya existe un producto con ese nombre en la empresa.');
  }

  private async ensureProductSkuAvailable(sku: string, companyId: string, transaction?: Transaction, excludeId?: string) {
    const product = await Product.findOne({
      where: { companyId, localId: { [Op.not]: null }, sku, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) },
      transaction,
      paranoid: false,
    });
    if (product) throw new HttpError(409, 'Ya existe un producto con ese código en la empresa.');
  }
}
