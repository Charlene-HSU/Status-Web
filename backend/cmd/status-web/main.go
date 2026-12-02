package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/api"
	"github.com/Charlene-HSU/Status-Web/backend/internal/auth"
	"github.com/Charlene-HSU/Status-Web/backend/internal/collector"
	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	role := flag.String("role", "", "collector, public-api, or internal-api")
	listen := flag.String("listen", "", "HTTP listen address")
	dbPath := flag.String("db", "data/status.db", "SQLite database path")
	services := flag.String("services", "../deploy/dev/services.yaml", "service definitions")
	kubeconfig := flag.String("kubeconfig", "", "collector-only kubeconfig (empty uses in-cluster credentials)")
	authMode := flag.String("auth", "access", "access or dev (internal-api)")
	production := flag.Bool("production", false, "enable production configuration constraints")
	flag.Parse()
	if *role != "collector" && *role != "public-api" && *role != "internal-api" {
		return fmt.Errorf("--role must be collector, public-api, or internal-api")
	}
	if *role != "collector" && *kubeconfig != "" {
		return fmt.Errorf("only collector accepts --kubeconfig")
	}
	c, err := config.Load(*services)
	if err != nil {
		return err
	}
	db, err := store.Open(*dbPath)
	if err != nil {
		return err
	}
	defer db.DB.Close()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if *role == "collector" {
		return (&collector.Collector{Config: c, DB: db}).Run(ctx, *kubeconfig)
	}
	serverAPI := &api.API{DB: db, Config: c}
	var handler http.Handler
	if *role == "public-api" {
		handler = serverAPI.Public()
		if *listen == "" {
			*listen = "127.0.0.1:8081"
		}
	} else {
		verifier := &auth.Verifier{}
		switch *authMode {
		case "dev":
			if *production {
				return fmt.Errorf("development auth is forbidden in production")
			}
			verifier.Dev = true
			serverAPI.Origin = "http://127.0.0.1:5174"
			if *listen == "" {
				*listen = "127.0.0.1:8082"
			}
			host, _, e := net.SplitHostPort(*listen)
			if e != nil || host != "127.0.0.1" {
				return fmt.Errorf("development auth must bind to 127.0.0.1")
			}
		case "access":
			verifier.Domain, err = config.TeamDomain(os.Getenv("CF_ACCESS_TEAM_DOMAIN"))
			if err != nil {
				return err
			}
			verifier.Audience = strings.TrimSpace(os.Getenv("CF_ACCESS_AUD"))
			verifier.Emails = map[string]bool{}
			for _, email := range strings.Split(os.Getenv("ALLOWED_EMAILS"), ",") {
				email = strings.ToLower(strings.TrimSpace(email))
				if email != "" {
					verifier.Emails[email] = true
				}
			}
			if verifier.Audience == "" || len(verifier.Emails) == 0 {
				return fmt.Errorf("CF_ACCESS_AUD and ALLOWED_EMAILS are required")
			}
			serverAPI.Origin = "https://ops.wowkfccc.link"
			if *listen == "" {
				*listen = "127.0.0.1:8082"
			}
		default:
			return fmt.Errorf("unsupported --auth mode")
		}
		handler = serverAPI.Internal(verifier)
	}
	server := &http.Server{Addr: *listen, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	log.Printf("%s listening on %s", *role, *listen)
	select {
	case err = <-done:
		if err != http.ErrServerClosed {
			return err
		}
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return server.Shutdown(shutdown)
	}
	return nil
}
