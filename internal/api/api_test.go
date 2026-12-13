package api

import "testing"

func TestValidURL(t *testing.T) {
	cases := map[string]bool{
		"https://example.com":        true,
		"http://127.0.0.1:8080/path": true,
		"https://example.com/?q=1#x": true,
		"":                           false,
		"example.com":                false,
		"ftp://example.com":          false,
		"httpfoo":                    false,
		"http://":                    false,
		"https://":                   false,
		"http:/missing-slash":        false,
		"javascript://x":             false,
		"HTTP://EXAMPLE.COM":         true, // url.Parse lower-cases the scheme
		"https://exa mple.com":       false,
	}
	for in, want := range cases {
		if got := validURL(in); got != want {
			t.Errorf("validURL(%q) = %v, want %v", in, got, want)
		}
	}
}
