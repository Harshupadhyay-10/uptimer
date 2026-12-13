package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/Harshupadhyay-10/uptimer/internal/checker"
	"github.com/Harshupadhyay-10/uptimer/internal/storage"
)

// Server holds the dependencies for our API.
type Server struct {
	store *storage.Store
}

// New creates a new Server and registers all routes.
func New(store *storage.Store) *Server {
	return &Server{store: store}
}

// RegisterRoutes wires up all HTTP routes on the given mux.
func (s *Server) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /targets", s.addTarget)
	mux.HandleFunc("GET /targets", s.listTargets)
	mux.HandleFunc("GET /targets/{id}/check", s.checkTarget)
	mux.HandleFunc("GET /targets/{id}/history", s.targetHistory)
}

// writeJSON is a helper that sends any value as a JSON response.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// writeError sends a JSON error message.
func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// addTarget handles POST /targets
// Body: {"url": "https://example.com"}
func (s *Server) addTarget(w http.ResponseWriter, r *http.Request) {
	var body struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if body.URL == "" {
		writeError(w, http.StatusBadRequest, "url is required")
		return
	}
	if !validURL(body.URL) {
		writeError(w, http.StatusBadRequest, "url must be an absolute http or https URL with a host")
		return
	}

	id, err := s.store.AddTarget(body.URL)
	if errors.Is(err, storage.ErrDuplicate) {
		writeError(w, http.StatusConflict, "target already exists")
		return
	}
	if err != nil {
		// Don't leak database internals to the client.
		writeError(w, http.StatusInternalServerError, "failed to add target")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"id":  id,
		"url": body.URL,
	})
}

// validURL accepts only absolute http(s) URLs that name a host.
func validURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

// lookupTarget parses the {id} path value and loads the target, writing the
// 400/404/500 response itself when that fails.
func (s *Server) lookupTarget(w http.ResponseWriter, r *http.Request) (storage.Target, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return storage.Target{}, false
	}
	t, err := s.store.GetTarget(id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "target not found")
		return storage.Target{}, false
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to fetch target")
		return storage.Target{}, false
	}
	return t, true
}

// listTargets handles GET /targets
func (s *Server) listTargets(w http.ResponseWriter, r *http.Request) {
	targets, err := s.store.ListTargets()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list targets")
		return
	}
	writeJSON(w, http.StatusOK, targets)
}

// checkTarget handles GET /targets/{id}/check
// Runs a live check against the target right now.
func (s *Server) checkTarget(w http.ResponseWriter, r *http.Request) {
	target, ok := s.lookupTarget(w, r)
	if !ok {
		return
	}
	id, targetURL := target.ID, target.URL

	result := checker.Check(targetURL, 5*time.Second)

	errMsg := ""
	if result.Err != nil {
		errMsg = result.Err.Error()
	}

	if saveErr := s.store.SaveCheck(id, result.StatusCode, result.Latency, result.Err, result.CheckedAt); saveErr != nil {
		writeError(w, http.StatusInternalServerError, "failed to save check")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"url":        targetURL,
		"status":     result.StatusCode,
		"latency_ms": result.Latency.Milliseconds(),
		"error":      errMsg,
		"checked_at": result.CheckedAt,
	})
}

// targetHistory handles GET /targets/{id}/history
func (s *Server) targetHistory(w http.ResponseWriter, r *http.Request) {
	target, ok := s.lookupTarget(w, r)
	if !ok {
		return
	}

	checks, err := s.store.ChecksForTarget(target.ID, 20)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to fetch history")
		return
	}

	writeJSON(w, http.StatusOK, checks)
}
