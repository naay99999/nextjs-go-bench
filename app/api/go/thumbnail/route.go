package route

import (
	"bytes"
	_ "embed"
	"image"
	"image/jpeg"
	"net/http"
	"os"
	"strconv"

	"golang.org/x/image/draw"
)

//go:embed photo.jpg
var source []byte

// THUMBNAIL_LIMIT caps how many images are resized at once. Unset means no cap.
var slots = func() chan struct{} {
	n, err := strconv.Atoi(os.Getenv("THUMBNAIL_LIMIT"))
	if err != nil || n < 1 {
		return nil
	}
	return make(chan struct{}, n)
}()

func GET(w http.ResponseWriter, r *http.Request) {
	if slots != nil {
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		case <-r.Context().Done():
			return
		}
	}
	img, err := jpeg.Decode(bytes.NewReader(source))
	if err != nil {
		http.Error(w, "decode failed", http.StatusInternalServerError)
		return
	}
	b := img.Bounds()
	thumb := image.NewRGBA(image.Rect(0, 0, 320, 320*b.Dy()/b.Dx()))
	draw.CatmullRom.Scale(thumb, thumb.Bounds(), img, b, draw.Src, nil)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, thumb, &jpeg.Options{Quality: 80}); err != nil {
		http.Error(w, "encode failed", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Write(out.Bytes())
}
