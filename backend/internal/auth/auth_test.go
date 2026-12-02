package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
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
