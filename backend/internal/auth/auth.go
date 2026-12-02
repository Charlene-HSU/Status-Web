package auth

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type contextKey struct{}
type Identity struct {
	Email   string
	Expires time.Time
}

func User(ctx context.Context) Identity { v, _ := ctx.Value(contextKey{}).(Identity); return v }

type Verifier struct {
	Domain    string
	Audience  string
	Emails    map[string]bool
	Client    *http.Client
	Dev       bool
	mu        sync.Mutex
	keys      map[string]*rsa.PublicKey
	fetched   time.Time
	attempted time.Time
}
type claims struct {
	Email string `json:"email"`
	jwt.RegisteredClaims
}

func (v *Verifier) refresh(ctx context.Context) error {
	if v.Client == nil {
		v.Client = &http.Client{Timeout: 5 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, "GET", v.Domain+"/cdn-cgi/access/certs", nil)
	if err != nil {
		return err
	}
	res, err := v.Client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return errors.New("JWKS unavailable")
	}
	var doc struct {
		Keys []struct {
			Kid string `json:"kid"`
			Kty string `json:"kty"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err = json.NewDecoder(http.MaxBytesReader(nil, res.Body, 1<<20)).Decode(&doc); err != nil {
		return err
	}
	keys := map[string]*rsa.PublicKey{}
	for _, k := range doc.Keys {
		if k.Kty != "RSA" || k.Kid == "" {
			continue
		}
		n, e := base64.RawURLEncoding.DecodeString(k.N)
		if e != nil {
			continue
		}
		ex, e := base64.RawURLEncoding.DecodeString(k.E)
		if e != nil || len(ex) > 4 {
			continue
		}
		exp := 0
		for _, b := range ex {
			exp = exp*256 + int(b)
		}
		if exp < 3 || len(n) < 256 {
			continue
		}
		keys[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: exp}
	}
	if len(keys) == 0 {
		return errors.New("JWKS has no RSA keys")
	}
	v.keys = keys
	v.fetched = time.Now()
	return nil
}
func (v *Verifier) Verify(ctx context.Context, token string) (Identity, error) {
	if v.Dev {
		return Identity{Email: "developer@localhost.test", Expires: time.Now().Add(time.Hour)}, nil
	}
	if token == "" || len(token) > 16384 {
		return Identity{}, errors.New("missing assertion")
	}
	c := &claims{}
	_, err := jwt.ParseWithClaims(token, c, func(t *jwt.Token) (interface{}, error) {
		kid, _ := t.Header["kid"].(string)
		if kid == "" {
			return nil, errors.New("missing kid")
		}
		v.mu.Lock()
		defer v.mu.Unlock()
		key := v.keys[kid]
		// Refresh for unknown kids (key rotation) and for keys older than 6 hours,
		// at most once per 5 seconds. A failed refresh keeps a cached key usable so
		// a JWKS outage does not lock the owner out.
		if (key == nil || time.Since(v.fetched) > 6*time.Hour) && time.Since(v.attempted) >= 5*time.Second {
			v.attempted = time.Now()
			if err := v.refresh(ctx); err == nil {
				key = v.keys[kid]
			} else if key == nil {
				return nil, err
			}
		}
		if key == nil {
			return nil, errors.New("unknown kid")
		}
		return key, nil
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithIssuer(v.Domain), jwt.WithAudience(v.Audience), jwt.WithExpirationRequired(), jwt.WithLeeway(5*time.Second))
	if err != nil || !v.Emails[strings.ToLower(c.Email)] {
		return Identity{}, errors.New("invalid assertion")
	}
	return Identity{Email: c.Email, Expires: c.ExpiresAt.Time}, nil
}
func (v *Verifier) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		identity, err := v.Verify(r.Context(), r.Header.Get("Cf-Access-Jwt-Assertion"))
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"error":"unauthorized"}`))
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), contextKey{}, identity)))
	})
}
