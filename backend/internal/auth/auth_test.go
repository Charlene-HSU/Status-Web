package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestAccessIdentity(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	v := Verifier{Domain: "https://example.cloudflareaccess.com", Audience: "status", Emails: map[string]bool{"owner@example.test": true}, keys: map[string]*rsa.PublicKey{"current": &key.PublicKey}, fetched: time.Now()}
	valid := claims{Email: "owner@example.test", RegisteredClaims: jwt.RegisteredClaims{Issuer: v.Domain, Audience: jwt.ClaimStrings{v.Audience}, ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}
	for name, modify := range map[string]func(*claims){"valid": func(*claims) {}, "wrong audience": func(c *claims) { c.Audience = jwt.ClaimStrings{"another-app"} }, "wrong issuer": func(c *claims) { c.Issuer = "elsewhere" }, "wrong user": func(c *claims) { c.Email = "other@example.test" }, "expired": func(c *claims) { c.ExpiresAt = jwt.NewNumericDate(time.Now().Add(-time.Hour)) }, "future": func(c *claims) { c.NotBefore = jwt.NewNumericDate(time.Now().Add(time.Hour)) }} {
		t.Run(name, func(t *testing.T) {
			c := valid
			modify(&c)
			token := jwt.NewWithClaims(jwt.SigningMethodRS256, c)
			token.Header["kid"] = "current"
			signed, err := token.SignedString(key)
			if err != nil {
				t.Fatal(err)
			}
			id, err := v.Verify(context.Background(), signed)
			if name == "valid" {
				if err != nil || id.Email != c.Email {
					t.Fatalf("valid assertion rejected: %v", err)
				}
			} else if err == nil {
				t.Fatal("invalid assertion accepted")
			}
		})
	}
}

func TestStaleKeysSurviveJWKSOutage(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	jwks := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer jwks.Close()
	v := Verifier{Domain: jwks.URL, Audience: "status", Emails: map[string]bool{"owner@example.test": true}, keys: map[string]*rsa.PublicKey{"current": &key.PublicKey}, fetched: time.Now().Add(-7 * time.Hour)}
	sign := func(kid string) string {
		c := claims{Email: "owner@example.test", RegisteredClaims: jwt.RegisteredClaims{Issuer: v.Domain, Audience: jwt.ClaimStrings{v.Audience}, ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}
		token := jwt.NewWithClaims(jwt.SigningMethodRS256, c)
		token.Header["kid"] = kid
		signed, err := token.SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return signed
	}
	for range 3 {
		if _, err := v.Verify(context.Background(), sign("current")); err != nil {
			t.Fatalf("cached key rejected during JWKS outage: %v", err)
		}
	}
	if calls != 1 {
		t.Fatalf("expected one throttled JWKS refresh, got %d", calls)
	}
	if _, err := v.Verify(context.Background(), sign("unknown")); err == nil {
		t.Fatal("unknown kid accepted")
	}
}
