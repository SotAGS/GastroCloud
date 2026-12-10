import { Op, Transaction } from 'sequelize';
import { Product, ProductRecipeItem } from '../models';

export class ProductRepository {
  async countActiveByIds(ids: string[], companyId: string, transaction?: Transaction): Promise<number> {
    return Product.count({
      where: { id: { [Op.in]: ids }, companyId, localId: { [Op.not]: null }, isActive: true },
      transaction,
    });
  }

  async listAvailableForSale(companyId: string, localId: string): Promise<Product[]> {
    const products = await Product.findAll({
      where: { companyId, localId: { [Op.not]: null }, isActive: true },
      include: [
        {
          association: 'stocks',
          where: { localId },
          required: false,
        },
      ],
      order: [['name', 'ASC']],
    });
    if (!products.length) return products;

    const productIds = products.map((product) => product.id);
    const recipes = await ProductRecipeItem.findAll({
      where: { companyId, productId: { [Op.in]: productIds } },
    });
    const recipesByProduct = new Map<string, ProductRecipeItem[]>();
    for (const item of recipes) {
      const items = recipesByProduct.get(item.productId) ?? [];
      items.push(item);
      recipesByProduct.set(item.productId, items);
    }
    const stockByProduct = new Map(products.map((product) => [
      product.id,
      Number(product.stocks?.find((stock) => stock.localId === localId)?.currentQuantity ?? 0),
    ]));

    return products.filter((product) => {
      const recipe = recipesByProduct.get(product.id) ?? [];
      const available = recipe.length
        ? recipe.every((item) => (stockByProduct.get(item.ingredientProductId) ?? 0) >= Number(item.quantity))
        : (stockByProduct.get(product.id) ?? 0) > 0;
      product.hasRecipe = recipe.length > 0;
      return available;
    });
  }

  async findActiveByIds(ids: string[], companyId: string, transaction: Transaction): Promise<Product[]> {
    return Product.findAll({
      where: { id: { [Op.in]: ids }, companyId, localId: { [Op.not]: null }, isActive: true },
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }
}
