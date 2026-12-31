package route

import (
	"bytes"
	_ "embed"
	"image"
	"image/jpeg"
	"net/http"

	"golang.org/x/image/draw"
)

//go:embed photo.jpg
var source []byte

func GET(w http.ResponseWriter, r *http.Request) {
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
