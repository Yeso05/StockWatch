export async function fetchAndCommitSnapshot<Products, History, Result>(
  fetchProducts: () => Promise<Products>,
  fetchHistory: () => Promise<History>,
  commit: (products: Products, history: History) => Promise<Result>,
): Promise<Result> {
  const [products, history] = await Promise.all([
    fetchProducts(),
    fetchHistory(),
  ]);
  return commit(products, history);
}
