package route

import "net/http"

// Does no work, so its latency shows how long a request waits for the server.
func GET(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"ok":true}`))
}
