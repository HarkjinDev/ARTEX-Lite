package server

import (
	"crypto/rand"
	"crypto/subtle"
	"fmt"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/Autumn-27/artex/config"
)

const (
	jwtKeyFilename    = "jwt.key"
	authPassKey       = "auth.password_hash"
	authPwdVersionKey = "auth.password_version"
	jwtTTL            = 7 * 24 * time.Hour
	keyChars          = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

	// The lower bound matches the setup page's frontend validation — validation that
	// lives only in the frontend is as good as none: hitting the API directly bypasses
	// it. The upper bound is bcrypt's hard limit: past 72 bytes GenerateFromPassword returns ErrPasswordTooLong; rejecting early beats a cryptic "password encryption failed".
	// Both apply to new passwords only (init, change-password); login never checks
	// length, so passwords set under the old 8-character minimum still log in.
	minPasswordRunes = 12
	maxPasswordBytes = 72
)

// errDataSourceUnavailable is the uniform reply when a password-related read fails.
// These handlers must never mistake a failed read for "not set": authInit once let an
// unauthenticated request through on a database error, overwriting the admin password.
const errDataSourceUnavailable = "Data source temporarily unavailable, please retry later"

// pwdState values. The zero value is unread, which still accepts a valid token
// at version 0. unreadable means a startup read failed and every token is rejected.
const (
	pwdUnread int32 = iota
	pwdReady
	pwdUnreadable
)

// validatePassword returns an empty string when passing, otherwise a reason ready to show the user.
func validatePassword(pw string) string {
	if utf8.RuneCountInString(pw) < minPasswordRunes {
		return fmt.Sprintf("Password must be at least %d characters", minPasswordRunes)
	}
	if len(pw) > maxPasswordBytes {
		return fmt.Sprintf("Password must not exceed %d bytes", maxPasswordBytes)
	}
	return ""
}

// jwtLegacyBaseDir is the second legacy key location (the executable's directory,
// where releases before ARTEX_JWT_KEY_DIR wrote the key). A var so tests can point it
// at a temp dir.
var jwtLegacyBaseDir = config.BaseDir

// loadOrCreateJWTKey reads the 32-byte signing key from keyDir/jwt.key. keyDir is
// ARTEX_JWT_KEY_DIR (the /app/keys volume in Docker) or the project base dir, NOT
// the browsable workspace root (dataDir) — the signing key must never be
// listable/downloadable via the file manager. When keyDir/jwt.key is missing, a key
// at dataDir/jwt.key, then at BaseDir()/jwt.key, is migrated (key preserved, so
// sessions stay valid) and the old file removed. Otherwise a random key is
// generated. An existing key file is never overwritten.
func loadOrCreateJWTKey(keyDir, dataDir string) ([]byte, error) {
	if err := os.MkdirAll(keyDir, 0o700); err != nil {
		return nil, fmt.Errorf("create jwt key dir: %w", err)
	}
	path := filepath.Join(keyDir, jwtKeyFilename)
	if _, err := os.Stat(path); os.IsNotExist(err) {
		if err := migrateJWTKey(path, dataDir); err != nil {
			return nil, err
		}
	}
	data, err := os.ReadFile(path)
	if err == nil {
		key := strings.TrimSpace(string(data))
		if len(key) < 32 {
			return nil, fmt.Errorf("jwt key %s is shorter than 32 bytes; fix or remove it (it is never overwritten)", path)
		}
		return []byte(key), nil
	}
	if !os.IsNotExist(err) {
		return nil, fmt.Errorf("read jwt key: %w", err)
	}
	buf := make([]byte, 32)
	for i := range buf {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(keyChars))))
		if err != nil {
			return nil, fmt.Errorf("generate jwt key: %w", err)
		}
		buf[i] = keyChars[n.Int64()]
	}
	if err := writeNewJWTKey(path, buf); err != nil {
		return nil, fmt.Errorf("write jwt key: %w", err)
	}
	log.Printf("[auth] new JWT key written to %s", path)
	return buf, nil
}

// migrateJWTKey copies the first legacy key found (dataDir, then BaseDir) to dst
// and removes the old file. Candidates equal to dst are skipped.
func migrateJWTKey(dst, dataDir string) error {
	for _, src := range []string{
		filepath.Join(dataDir, jwtKeyFilename),
		filepath.Join(jwtLegacyBaseDir(), jwtKeyFilename),
	} {
		if samePath(src, dst) {
			continue
		}
		data, err := os.ReadFile(src)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			log.Printf("[auth] cannot read legacy JWT key %s: %v", src, err)
			continue
		}
		if err := writeNewJWTKey(dst, data); err != nil {
			return fmt.Errorf("migrate jwt key from %s: %w", src, err)
		}
		if err := os.Remove(src); err != nil {
			log.Printf("[auth] JWT key copied to %s but the old file %s could not be removed: %v", dst, src, err)
		}
		log.Printf("[auth] JWT key migrated from %s to %s", src, dst)
		return nil
	}
	return nil
}

// writeNewJWTKey creates path with mode 0600, failing if it already exists.
func writeNewJWTKey(path string, data []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		f.Close()
		_ = os.Remove(path)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(path)
		return err
	}
	return nil
}

func samePath(a, b string) bool {
	if absA, err := filepath.Abs(a); err == nil {
		a = absA
	}
	if absB, err := filepath.Abs(b); err == nil {
		b = absB
	}
	return a == b
}

// sessionClaims carries the password version the token was signed under.
// Two changes in the same second get different versions, so a cutoff based on
// the issued-at second cannot leave the older token valid.
type sessionClaims struct {
	Pwd int64 `json:"pwd"`
	jwt.RegisteredClaims
}

// signJWT issues a 7-day HS256 token for user ARTEX at password version 0.
func signJWT(key []byte) (string, error) {
	return signJWTVersion(key, 0)
}

// signJWTVersion issues a 7-day HS256 token bound to a password version.
func signJWTVersion(key []byte, version int64) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, sessionClaims{
		Pwd: version,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "ARTEX",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(jwtTTL)),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}).SignedString(key)
}

// verifyJWT returns true when tokenStr is a valid, non-expired HS256 token.
// version 0 means no password change is stored yet, and any valid token is
// accepted. A later version requires the token's pwd claim to equal it.
func verifyJWT(tokenStr string, key []byte, version int64) bool {
	claims := &sessionClaims{}
	t, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return key, nil
	})
	if err != nil || !t.Valid {
		return false
	}
	if version > 0 && claims.Pwd != version {
		return false
	}
	return true
}

// sessionOK reports whether token is still a session for the password version
// this process has loaded. A failed version read rejects every token until
// login reads the counter again.
func (s *Server) sessionOK(token string) bool {
	if s.pwdState.Load() == pwdUnreadable {
		return false
	}
	return verifyJWT(token, s.jwtKey, s.pwdVersion.Load())
}

func (s *Server) passwordHashKey() string {
	if s.authHashKey != "" {
		return s.authHashKey
	}
	return authPassKey
}

func (s *Server) passwordVersionKey() string {
	if s.authVersionKey != "" {
		return s.authVersionKey
	}
	return authPwdVersionKey
}

// applyPasswordVersion records a version that was just committed.
func (s *Server) applyPasswordVersion(n int64) {
	s.pwdVersion.Store(n)
	s.pwdState.Store(pwdReady)
}

// jwtSubject returns the subject of tokenStr when it is a valid, non-expired
// HS256 token, and "" otherwise.
func jwtSubject(tokenStr string, key []byte) string {
	var claims jwt.RegisteredClaims
	t, err := jwt.ParseWithClaims(tokenStr, &claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return key, nil
	})
	if err != nil || !t.Valid {
		return ""
	}
	return claims.Subject
}

// approver is who a human decision is recorded for: ARTEX Lite operates in
// loopback-only single-local-user mode without login/JWT sessions.
func (s *Server) approver(_ *http.Request) string {
	return "local-user"
}

// extractToken reads the JWT from Authorization: Bearer header,
// artex_token cookie, or ?token= query param (for SSE connections).
func extractToken(r *http.Request) string {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	if c, err := r.Cookie("artex_token"); err == nil && c.Value != "" {
		return c.Value
	}
	return r.URL.Query().Get("token")
}

func isLoopbackHostHeader(hostHeader string) bool {
	h := strings.TrimSpace(hostHeader)
	if h == "" {
		return true
	}
	if host, _, err := net.SplitHostPort(h); err == nil {
		h = host
	}
	h = strings.ToLower(strings.Trim(h, "[]"))
	if h == "localhost" || h == "127.0.0.1" || h == "::1" {
		return true
	}
	if ip := net.ParseIP(h); ip != nil && ip.IsLoopback() {
		return true
	}
	return false
}

func isLoopbackRemoteAddr(remoteAddr string) bool {
	if strings.TrimSpace(remoteAddr) == "" {
		return true
	}
	host := remoteAddr
	if h, _, err := net.SplitHostPort(remoteAddr); err == nil {
		host = h
	}
	host = strings.Trim(host, "[]")
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// requireAuth enforces ARTEX Lite's loopback-only single-local-user boundary
// without login or JWT authentication.
func (s *Server) requireAuth(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.streamAuthorized(r) {
			writeErr(w, 403, "ARTEX Lite is restricted to loopback (127.0.0.1 / localhost) access")
			return
		}
		h.ServeHTTP(w, r)
	})
}

// streamAuthorized checks the same loopback-only boundary for SSE endpoints
// without requiring a JWT session token.
func (s *Server) streamAuthorized(r *http.Request) bool {
	return isLoopbackHostHeader(r.Host) || isLoopbackRemoteAddr(r.RemoteAddr)
}

// GET /api/auth/status — ARTEX Lite runs as a loopback-only single local user with login disabled.
func (s *Server) authStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]any{
		"initialized":   true,
		"authenticated": true,
		"auth_disabled": true,
		"user":          "local-user",
		"mode":          "lite-local",
	})
}

// initSetupToken is a no-op in ARTEX Lite because login/password auth is removed.
func (s *Server) initSetupToken() {}

// loadPasswordVersion reads auth.password_version. A missing key leaves the
// version at zero, which accepts every valid token. A read that still fails
// after three tries rejects every token. Login calls this again when the
// state is unreadable, and stays closed if that read fails too.
func (s *Server) loadPasswordVersion() {
	if s.m == nil || s.m.pg == nil {
		return
	}
	var raw string
	var ok bool
	var err error
	for attempt := 1; attempt <= 3; attempt++ {
		raw, ok, err = s.m.pg.GetSetting(s.passwordVersionKey())
		if err == nil {
			break
		}
		log.Printf("[auth] password version attempt %d/3: %v", attempt, err)
		if attempt < 3 {
			time.Sleep(time.Duration(attempt) * 100 * time.Millisecond)
		}
	}
	if err != nil {
		log.Printf("[auth] password version unreadable; rejecting sessions until login can read it: %v", err)
		s.pwdState.Store(pwdUnreadable)
		return
	}
	if !ok || raw == "" {
		s.pwdVersion.Store(0)
		s.pwdState.Store(pwdReady)
		return
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 0 {
		log.Printf("[auth] password version %q is not a counter; rejecting sessions until login can read it", raw)
		s.pwdState.Store(pwdUnreadable)
		return
	}
	s.applyPasswordVersion(n)
}

// checkSetupToken compares got with the active setup token in constant time.
// It fails when no token is active.
func (s *Server) checkSetupToken(got string) bool {
	s.setupMu.Lock()
	defer s.setupMu.Unlock()
	return s.setupToken != "" && subtle.ConstantTimeCompare([]byte(got), []byte(s.setupToken)) == 1
}

// POST /api/auth/init — disabled in ARTEX Lite.
func (s *Server) authInit(w http.ResponseWriter, _ *http.Request) {
	writeErr(w, 410, "Authentication is disabled in ARTEX Lite (loopback-only single local user)")
}

// POST /api/auth/change-password — disabled in ARTEX Lite.
func (s *Server) authChangePassword(w http.ResponseWriter, _ *http.Request) {
	writeErr(w, 410, "Authentication is disabled in ARTEX Lite (loopback-only single local user)")
}

// POST /api/auth/login — disabled in ARTEX Lite.
func (s *Server) authLogin(w http.ResponseWriter, _ *http.Request) {
	writeErr(w, 410, "Authentication is disabled in ARTEX Lite (loopback-only single local user)")
}

// login is authLogin past the data-source check; getSetting is pg.GetSetting,
// a parameter so tests can run it without PostgreSQL. Every attempt counts
// against the caller's IP (s.loginLimit, keyed by clientIP) and a successful
// one clears it. There is no per-account lockout and no password length check here.
func (s *Server) login(w http.ResponseWriter, r *http.Request, getSetting func(string) (string, bool, error)) {
	ip := clientIP(r, s.trustedProxies)
	if wait := s.loginLimit.allow(ip); wait > 0 {
		secs := int((wait + time.Second - 1) / time.Second)
		w.Header().Set("Retry-After", strconv.Itoa(secs))
		writeErr(w, 429, fmt.Sprintf("Too many login attempts, try again in %d seconds", secs))
		return
	}
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &req); err != nil {
		writeErr(w, 400, "Invalid request format")
		return
	}
	if req.Username != "ARTEX" {
		writeErr(w, 401, "Incorrect username or password")
		return
	}
	hash, ok, err := getSetting(s.passwordHashKey())
	if err != nil {
		writeErr(w, 503, errDataSourceUnavailable)
		return
	}
	if !ok || hash == "" {
		writeErr(w, 403, "Password not initialized; set a password first")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)); err != nil {
		writeErr(w, 401, "Incorrect username or password")
		return
	}
	s.loginLimit.reset(ip)
	if s.pwdState.Load() == pwdUnreadable {
		s.loadPasswordVersion()
	}
	if s.pwdState.Load() == pwdUnreadable {
		writeErr(w, 503, errDataSourceUnavailable)
		return
	}
	tok, err := signJWTVersion(s.jwtKey, s.pwdVersion.Load())
	if err != nil {
		writeErr(w, 500, "token generation failed")
		return
	}
	writeJSON(w, 200, map[string]any{"token": tok})
}
