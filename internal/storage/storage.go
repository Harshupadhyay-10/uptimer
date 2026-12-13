package storage

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// ErrDuplicate is returned when a target URL is already being monitored.
var ErrDuplicate = errors.New("target already exists")

// Store wraps a database connection for persisting check results.
type Store struct {
	db *sql.DB
}

// New opens (or creates) a SQLite database at the given path
// and ensures the required tables exist.
func New(path string) (*Store, error) {
	// WAL lets reads run alongside a write; busy_timeout makes a writer wait
	// for the lock instead of failing at once with SQLITE_BUSY.
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	// SQLite allows one writer at a time. A single pooled connection serialises
	// writes from the API and the scheduler inside this process, so concurrent
	// requests queue up rather than returning "database is locked".
	db.SetMaxOpenConns(1)

	if err := db.Ping(); err != nil {
		return nil, err
	}

	schema := `
	CREATE TABLE IF NOT EXISTS targets (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		url TEXT NOT NULL UNIQUE,
		created_at DATETIME NOT NULL
	);

	CREATE TABLE IF NOT EXISTS checks (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		target_id INTEGER NOT NULL,
		status_code INTEGER,
		latency_ms INTEGER,
		error TEXT,
		checked_at DATETIME NOT NULL,
		FOREIGN KEY (target_id) REFERENCES targets(id)
	);
	`
	if _, err := db.Exec(schema); err != nil {
		return nil, err
	}

	return &Store{db: db}, nil
}

// SaveCheck inserts a single check result into the database.
func (s *Store) SaveCheck(targetID int64, statusCode int, latency time.Duration, checkErr error, checkedAt time.Time) error {
	errMsg := ""
	if checkErr != nil {
		errMsg = checkErr.Error()
	}

	_, err := s.db.Exec(
		`INSERT INTO checks (target_id, status_code, latency_ms, error, checked_at) VALUES (?, ?, ?, ?, ?)`,
		targetID, statusCode, latency.Milliseconds(), errMsg, checkedAt,
	)
	return err
}

// Close closes the underlying database connection.
func (s *Store) Close() error {
	return s.db.Close()
}

// Target represents a URL being monitored.
type Target struct {
	ID        int64     `json:"id"`
	URL       string    `json:"url"`
	CreatedAt time.Time `json:"created_at"`
}

// AddTarget inserts a new URL to monitor and returns its ID.
// It returns ErrDuplicate if the URL is already monitored.
func (s *Store) AddTarget(url string) (int64, error) {
	res, err := s.db.Exec(
		`INSERT INTO targets (url, created_at) VALUES (?, ?)`,
		url, time.Now(),
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			return 0, ErrDuplicate
		}
		return 0, err
	}
	return res.LastInsertId()
}

// GetTarget returns the target with the given ID, or sql.ErrNoRows.
func (s *Store) GetTarget(id int64) (Target, error) {
	var t Target
	err := s.db.QueryRow(`SELECT id, url, created_at FROM targets WHERE id = ?`, id).Scan(&t.ID, &t.URL, &t.CreatedAt)
	return t, err
}

// ListTargets returns all monitored targets. It never returns a nil slice,
// so an empty list encodes as [] rather than null.
func (s *Store) ListTargets() ([]Target, error) {
	rows, err := s.db.Query(`SELECT id, url, created_at FROM targets`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	targets := []Target{}
	for rows.Next() {
		var t Target
		if err := rows.Scan(&t.ID, &t.URL, &t.CreatedAt); err != nil {
			return nil, err
		}
		targets = append(targets, t)
	}
	return targets, rows.Err()
}

// Check represents a single historical check result.
type Check struct {
	ID         int64     `json:"id"`
	TargetID   int64     `json:"target_id"`
	StatusCode int       `json:"status_code"`
	LatencyMs  int64     `json:"latency_ms"`
	Error      string    `json:"error"`
	CheckedAt  time.Time `json:"checked_at"`
}

// ChecksForTarget returns the most recent checks for a given target, newest first.
// It never returns a nil slice.
func (s *Store) ChecksForTarget(targetID int64, limit int) ([]Check, error) {
	rows, err := s.db.Query(
		`SELECT id, target_id, status_code, latency_ms, error, checked_at
		 FROM checks WHERE target_id = ? ORDER BY checked_at DESC LIMIT ?`,
		targetID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	checks := []Check{}
	for rows.Next() {
		var c Check
		if err := rows.Scan(&c.ID, &c.TargetID, &c.StatusCode, &c.LatencyMs, &c.Error, &c.CheckedAt); err != nil {
			return nil, err
		}
		checks = append(checks, c)
	}
	return checks, rows.Err()
}
