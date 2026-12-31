package route

import (
	"cmp"
	"encoding/json"
	"net/http"
	"slices"
)

type order struct{ product, month, qty, price int }

type productTotal struct {
	Product int `json:"product"`
	Revenue int `json:"revenue"`
}

// Same generator as route.ts, so both sides aggregate identical data.
var orders = func() []order {
	seed := 42
	next := func(n int) int {
		seed = (seed * 48271) % 2147483647
		return seed % n
	}
	out := make([]order, 200_000)
	for i := range out {
		out[i] = order{next(500), next(12), 1 + next(5), 20 + next(980)}
	}
	return out
}()

func GET(w http.ResponseWriter, r *http.Request) {
	var months [12]int
	products := map[int]int{}
	for _, o := range orders {
		total := o.qty * o.price
		months[o.month] += total
		products[o.product] += total
	}
	top := make([]productTotal, 0, len(products))
	for p, rev := range products {
		top = append(top, productTotal{p, rev})
	}
	slices.SortFunc(top, func(a, b productTotal) int {
		return cmp.Or(cmp.Compare(b.Revenue, a.Revenue), cmp.Compare(a.Product, b.Product))
	})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"months": months, "top": top[:10]})
}
