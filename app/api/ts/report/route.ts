export const dynamic = "force-dynamic";

type Order = { product: number; month: number; qty: number; price: number };

// Same generator as route.go, so both sides aggregate identical data.
let seed = 42;
const next = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
const orders: Order[] = Array.from({ length: 200_000 }, () => ({
  product: next(500),
  month: next(12),
  qty: 1 + next(5),
  price: 20 + next(980),
}));

export function GET() {
  const months = new Array<number>(12).fill(0);
  const products = new Map<number, number>();
  for (const o of orders) {
    const total = o.qty * o.price;
    months[o.month] += total;
    products.set(o.product, (products.get(o.product) ?? 0) + total);
  }
  const top = [...products]
    .map(([product, revenue]) => ({ product, revenue }))
    .sort((a, b) => b.revenue - a.revenue || a.product - b.product)
    .slice(0, 10);
  return Response.json({ months, top });
}
