package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Harshupadhyay-10/uptimer/internal/api"
	"github.com/Harshupadhyay-10/uptimer/internal/scheduler"
	"github.com/Harshupadhyay-10/uptimer/internal/storage"
)

func main() {
	store, err := storage.New("uptimer.db")
	if err != nil {
		log.Fatal("failed to open storage:", err)
	}
	defer store.Close()

	// Start background scheduler — checks every 30 seconds
	sched := scheduler.New(store, 30*time.Second)
	sched.Start()
	defer sched.Stop()

	// Start REST API
	mux := http.NewServeMux()
	server := api.New(store)
	server.RegisterRoutes(mux)

	srv := &http.Server{Addr: ":8080", Handler: mux}

	// Graceful shutdown on Ctrl+C: stop accepting requests and let in-flight
	// ones finish, then return from main so the deferred sched.Stop() and
	// store.Close() run. (os.Exit would skip them.)
	go func() {
		quit := make(chan os.Signal, 1)
		signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
		<-quit
		log.Println("Shutting down...")
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(ctx); err != nil {
			log.Println("shutdown:", err)
		}
	}()

	log.Println("Uptimer API running on http://localhost:8080")
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
