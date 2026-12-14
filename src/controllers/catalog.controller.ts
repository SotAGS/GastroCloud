import { NextFunction, Request, Response } from 'express';
import { CatalogService } from '../services/catalog.service';
import { HttpError } from '../utils/http-error.util';
import { validationResult } from 'express-validator';
import { ProductType } from '../enums/product-type.enum';

const getRecipeItems = (body: Request['body'], create = false) => {
  if (body.productType !== ProductType.PRODUCT) return [];
  if (body.noAdditionalIngredients === 'on') return create ? [] : undefined;
  if (body.recipeItems === undefined) return undefined;
  const entries = Array.isArray(body.recipeItems) ? body.recipeItems : [body.recipeItems];
  return entries
    .filter((entry: any) => entry && entry.ingredientProductId && entry.quantity !== '')
    .map((entry: any) => ({ ingredientProductId: String(entry.ingredientProductId), quantity: Number(entry.quantity) }));
};

export class CatalogController {
  private readonly catalogService = new CatalogService();

  async products(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const [products, categories, locals, rawMaterials, suppliers] = await Promise.all([
        this.catalogService.listProducts(req.session.user!),
        this.catalogService.listProductCategories(req.session.user!),
        this.catalogService.listBranches(req.session.user!),
        this.catalogService.listRawMaterials(req.session.user!),
        this.catalogService.listActiveSuppliers(req.session.user!),
      ]);
      const requestedOrder = String(req.query.orden ?? 'codigo');
      const orderBy = ['codigo', 'categoria', 'tipo'].includes(requestedOrder) ? requestedOrder : 'codigo';
      res.render('catalogo/productos', { products, categories, locals, rawMaterials, suppliers, orderBy, user: req.session.user, error: null });
    } catch (error) {
      next(error);
    }
  }

  async createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.createCatalogItem(req, res, next, ProductType.PRODUCT);
  }

  async createRawMaterial(req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.createCatalogItem(req, res, next, ProductType.RAW_MATERIAL);
  }

  private async createCatalogItem(req: Request, res: Response, next: NextFunction, productType: ProductType): Promise<void> {
    try {
      await this.catalogService.createProduct(req.session.user!, {
        localId: String(req.body.localId ?? ''),
        categoryId: productType === ProductType.RAW_MATERIAL ? '' : String(req.body.categoryId ?? ''),
        supplierId: String(req.body.supplierId ?? ''),
        name: String(req.body.name ?? ''),
        sku: String(req.body.sku ?? ''),
        description: String(req.body.description ?? ''),
        unit: String(req.body.unit ?? ''),
        salePrice: productType === ProductType.RAW_MATERIAL ? 0 : Number(req.body.salePrice),
        initialQuantity: Number(req.body.initialQuantity ?? 0),
        minimumQuantity: Number(req.body.minimumQuantity ?? 0),
        productType,
        recipeItems: getRecipeItems(req.body, true),
      });
      res.redirect(productType === ProductType.RAW_MATERIAL ? '/catalogo/productos#insumos' : '/catalogo/productos');
    } catch (error) {
      next(error);
    }
  }

  async updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.updateProduct(req.session.user!, String(req.params.id), {
        localId: String(req.body.localId ?? ''),
        categoryId: String(req.body.categoryId ?? ''),
        supplierId: String(req.body.supplierId ?? ''),
        name: String(req.body.name ?? ''),
        sku: String(req.body.sku ?? ''),
        description: String(req.body.description ?? ''),
        unit: String(req.body.unit ?? ''),
        salePrice: Number(req.body.salePrice),
        initialQuantity: 0,
        currentQuantity:
          req.body.currentQuantity === undefined || req.body.currentQuantity === ''
            ? undefined
            : Number(req.body.currentQuantity),
        productType: String(req.body.productType ?? '') as ProductType,
        recipeItems: getRecipeItems(req.body),
      });
      res.redirect('/catalogo/productos');
    } catch (error) {
      next(error);
    }
  }

  async setProductActive(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const productId = String(req.params.id);
      if (req.body.isActive === 'true') await this.catalogService.reactivateProduct(req.session.user!, productId);
      else await this.catalogService.deactivateProduct(req.session.user!, productId);
      res.redirect('/catalogo/productos');
    } catch (error) {
      next(error);
    }
  }

  async permanentlyDeleteProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.permanentlyDeleteProduct(req.session.user!, String(req.params.id));
      res.redirect('/catalogo/productos');
    } catch (error) {
      next(error);
    }
  }

  async productRecipe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await this.catalogService.getProductRecipe(req.session.user!, String(req.params.id));
      res.render('catalogo/receta', { ...data, user: req.session.user, error: null });
    } catch (error) { next(error); }
  }

  async addRecipeIngredient(req: Request, res: Response, next: NextFunction): Promise<void> {
    const productId = String(req.params.id);
    try {
      await this.catalogService.saveProductRecipeItem(req.session.user!, productId, {
        ingredientProductId: String(req.body.ingredientProductId ?? ''), quantity: Number(req.body.quantity),
      });
      res.redirect(`/catalogo/productos/${productId}/receta`);
    } catch (error) {
      if (error instanceof HttpError) {
        try {
          const data = await this.catalogService.getProductRecipe(req.session.user!, productId);
          res.status(error.statusCode).render('catalogo/receta', { ...data, user: req.session.user, error: error.message });
        } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async removeRecipeIngredient(req: Request, res: Response, next: NextFunction): Promise<void> {
    const productId = String(req.params.id);
    try {
      await this.catalogService.removeProductRecipeItem(req.session.user!, productId, String(req.params.ingredientId));
      res.redirect(`/catalogo/productos/${productId}/receta`);
    } catch (error) {
      if (error instanceof HttpError) {
        try {
          const data = await this.catalogService.getProductRecipe(req.session.user!, productId);
          res.status(error.statusCode).render('catalogo/receta', { ...data, user: req.session.user, error: error.message });
        } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async categories(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const [categories, locals] = await Promise.all([
        this.catalogService.listCategories(req.session.user!),
        this.catalogService.listBranches(req.session.user!),
      ]);
      res.render('catalogo/categorias', { categories, locals, user: req.session.user });
    } catch (error) {
      next(error);
    }
  }

  async createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.createCategory(req.session.user!, {
        localId: String(req.body.localId ?? ''),
        name: String(req.body.name ?? ''),
      });
      res.redirect('/catalogo/categorias');
    } catch (error) {
      next(error);
    }
  }

  async updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.updateCategory(req.session.user!, String(req.params.id), {
        localId: String(req.body.localId ?? ''),
        name: String(req.body.name ?? ''),
      });
      res.redirect('/catalogo/categorias');
    } catch (error) {
      next(error);
    }
  }

  async deactivateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.setCategoryActive(
        req.session.user!,
        String(req.params.id),
        req.body.isActive === 'true',
      );
      res.redirect('/catalogo/categorias');
    } catch (error) {
      next(error);
    }
  }

  async suppliers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.renderSuppliers(req, res);
    } catch (error) {
      if (error instanceof HttpError) {
        const [field, message] = error.message.includes('|') ? error.message.split('|', 2) : ['', error.message];
        try {
          await this.renderSuppliers(req, res, { createValues: this.supplierPayload(req), createErrors: field ? { [field]: message } : {}, status: error.statusCode });
        } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async createSupplier(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.createSupplier(req.session.user!, this.supplierPayload(req));
      res.redirect('/catalogo/proveedores');
    } catch (error) {
      next(error);
    }
  }

  async validateSupplier(req: Request, res: Response, next: NextFunction): Promise<void> {
    const errors = validationResult(req).array({ onlyFirstError: true });
    if (errors.length === 0) { next(); return; }
    const fieldErrors: Record<string, string> = {};
    for (const error of errors) {
      const field = 'path' in error ? error.path : '';
      if (field) fieldErrors[field] = error.msg;
    }
    try {
      await this.renderSuppliers(req, res, { createValues: this.supplierPayload(req), createErrors: fieldErrors, status: 400 });
    } catch (error) { next(error); }
  }

  async updateSupplier(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.updateSupplier(req.session.user!, String(req.params.id), this.supplierPayload(req));
      res.redirect('/catalogo/proveedores');
    } catch (error) {
      next(error);
    }
  }

  async setSupplierActive(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.catalogService.setSupplierActive(
        req.session.user!,
        String(req.params.id),
        req.body.isActive === 'true',
      );
      res.redirect('/catalogo/proveedores');
    } catch (error) {
      next(error);
    }
  }

  private supplierPayload(req: Request) {
    return {
      businessName: String(req.body.businessName ?? ''),
      taxId: String(req.body.taxId ?? ''),
      email: String(req.body.email ?? ''),
      phone: String(req.body.phone ?? ''),
      address: String(req.body.address ?? ''),
    };
  }

  private async renderSuppliers(
    req: Request,
    res: Response,
    state: { createValues?: Record<string, string>; createErrors?: Record<string, string>; status?: number } = {},
  ): Promise<void> {
    const suppliers = await this.catalogService.listSuppliers(req.session.user!);
    res.status(state.status ?? 200).render('catalogo/proveedores', {
      suppliers, user: req.session.user, createValues: state.createValues ?? {}, createErrors: state.createErrors ?? {},
    });
  }
}
