package db

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

const ObservabilitySettingsKey = "observability.config"

// ObservabilitySettings controls native trace collection, retention, auto-refresh,
// and optional OTLP/HTTP export. Raw prompt/response storage is always false in
// ARTEX Lite and Guardrail Audit is never pruned by observability retention.
type ObservabilitySettings struct {
	Enabled           bool   `json:"enabled"`
	TraceRetentionDay int    `json:"trace_retention_days"`
	AutoRefreshSec    int    `json:"auto_refresh_sec"`
	OTLPExportEnabled bool   `json:"otlp_export_enabled"`
	OTLPEndpoint      string `json:"otlp_endpoint"`
	// Read-only immutable privacy guarantees returned to UI.
	RawPromptStorage   bool `json:"raw_prompt_storage"`
	RawResponseStorage bool `json:"raw_response_storage"`
}

// DefaultObservabilitySettings returns ARTEX Lite's safe offline-first defaults.
func DefaultObservabilitySettings() ObservabilitySettings {
	return ObservabilitySettings{
		Enabled:            true,
		TraceRetentionDay:  14,
		AutoRefreshSec:     0,
		OTLPExportEnabled:  false,
		OTLPEndpoint:       "",
		RawPromptStorage:   false,
		RawResponseStorage: false,
	}
}

// NormalizeObservabilitySettings clamps invalid values and enforces immutable privacy flags.
func NormalizeObservabilitySettings(s ObservabilitySettings) ObservabilitySettings {
	if s.TraceRetentionDay < 1 {
		s.TraceRetentionDay = 14
	}
	if s.TraceRetentionDay > 365 {
		s.TraceRetentionDay = 365
	}
	switch s.AutoRefreshSec {
	case 0, 10, 30, 60:
	default:
		s.AutoRefreshSec = 0
	}
	s.OTLPEndpoint = strings.TrimSpace(s.OTLPEndpoint)
	if s.OTLPEndpoint == "" {
		s.OTLPExportEnabled = false
	}
	// Immutable in ARTEX Lite: never store raw prompts/responses in observability spans.
	s.RawPromptStorage = false
	s.RawResponseStorage = false
	return s
}

func (d *DB) GetObservabilitySettings() (ObservabilitySettings, error) {
	def := DefaultObservabilitySettings()
	if d == nil {
		return def, nil
	}
	raw, ok, err := d.GetSetting(ObservabilitySettingsKey)
	if err != nil {
		return def, err
	}
	if !ok || strings.TrimSpace(raw) == "" {
		return def, nil
	}
	var out ObservabilitySettings
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return def, nil
	}
	return NormalizeObservabilitySettings(out), nil
}

func (d *DB) SaveObservabilitySettings(s ObservabilitySettings) (ObservabilitySettings, error) {
	norm := NormalizeObservabilitySettings(s)
	if d == nil {
		return norm, nil
	}
	b, err := json.Marshal(norm)
	if err != nil {
		return norm, err
	}
	if err := d.SetSetting(ObservabilitySettingsKey, string(b)); err != nil {
		return norm, err
	}
	return norm, nil
}

// ObsTableStorage reports row count and disk footprint for one telemetry table.
type ObsTableStorage struct {
	Table     string `json:"table"`
	Label     string `json:"label"`
	Rows      int64  `json:"rows"`
	SizeBytes int64  `json:"size_bytes"`
	Protected bool   `json:"protected"`
	Note      string `json:"note"`
}

// ObservabilityStorageStats summarizes PostgreSQL footprint for observability & audit tables.
type ObservabilityStorageStats struct {
	Tables        []ObsTableStorage `json:"tables"`
	OldestSpanTS  *time.Time        `json:"oldest_span_ts,omitempty"`
	NewestSpanTS  *time.Time        `json:"newest_span_ts,omitempty"`
	TotalBytes    int64             `json:"total_bytes"`
}

func (d *DB) GetObservabilityStorageStats() (ObservabilityStorageStats, error) {
	out := ObservabilityStorageStats{Tables: []ObsTableStorage{}}
	if d == nil {
		return out, nil
	}
	specs := []struct {
		table     string
		label     string
		protected bool
		note      string
	}{
		{"obs_spans", "Trace Spans (OTel)", false, "Pruned automatically by trace retention policy"},
		{"llm_usage", "LLM Usage Metering", false, "Compact token & latency ledger (retained)"},
		{"guardrail_audit", "Guardrail Audit", true, "Protected — never pruned by observability cleanup"},
		{"server_logs", "System Logs", false, "Backend runtime logs"},
	}
	for _, sp := range specs {
		item := ObsTableStorage{
			Table:     sp.table,
			Label:     sp.label,
			Protected: sp.protected,
			Note:      sp.note,
		}
		var rows, size int64
		_ = d.QueryRow(fmt.Sprintf(`SELECT COUNT(*), COALESCE(pg_total_relation_size('%s'), 0) FROM %s`, sp.table, sp.table)).Scan(&rows, &size)
		item.Rows = rows
		item.SizeBytes = size
		out.TotalBytes += size
		out.Tables = append(out.Tables, item)
	}
	var oldest, newest sql.NullTime
	if d.QueryRow(`SELECT MIN(start_ts), MAX(start_ts) FROM obs_spans`).Scan(&oldest, &newest) == nil {
		if oldest.Valid {
			t := oldest.Time.UTC()
			out.OldestSpanTS = &t
		}
		if newest.Valid {
			t := newest.Time.UTC()
			out.NewestSpanTS = &t
		}
	}
	return out, nil
}

// PruneExpiredObsSpans deletes ONLY obs_spans older than retentionDays.
// Never modifies guardrail_audit, tasks, findings, evidence, or llm_usage.
func (d *DB) PruneExpiredObsSpans(retentionDays int) (int64, error) {
	if d == nil {
		return 0, nil
	}
	if retentionDays < 1 {
		retentionDays = 1
	}
	cutoff := time.Now().UTC().Add(-time.Duration(retentionDays) * 24 * time.Hour)
	res, err := d.Exec(`DELETE FROM obs_spans WHERE start_ts < $1`, cutoff)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// ObsModelPricing represents the editable per-1M-token pricing row for an LLM profile.
type ObsModelPricing struct {
	ProfileID           int64   `json:"profile_id"`
	ProfileName         string  `json:"profile_name"`
	Format              string  `json:"format"`
	Model               string  `json:"model"`
	PriceInputPerM      float64 `json:"price_input_per_m"`
	PriceOutputPerM     float64 `json:"price_output_per_m"`
	PriceCacheReadPerM  float64 `json:"price_cache_read_per_m"`
	PriceCacheWritePerM float64 `json:"price_cache_write_per_m"`
}

func (d *DB) ListObsModelPricing() ([]ObsModelPricing, error) {
	out := []ObsModelPricing{}
	if d == nil {
		return out, nil
	}
	rows, err := d.Query(`
SELECT id, name, format, model,
       COALESCE(price_input_per_m, 0),
       COALESCE(price_output_per_m, 0),
       COALESCE(price_cache_read_per_m, 0),
       COALESCE(price_cache_write_per_m, 0)
FROM llm_profiles
ORDER BY is_default DESC, priority ASC, id ASC`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var p ObsModelPricing
		if rows.Scan(&p.ProfileID, &p.ProfileName, &p.Format, &p.Model, &p.PriceInputPerM, &p.PriceOutputPerM, &p.PriceCacheReadPerM, &p.PriceCacheWritePerM) == nil {
			out = append(out, p)
		}
	}
	return out, nil
}

func (d *DB) UpdateProfilePricing(id int64, inputPerM, outputPerM, cacheReadPerM, cacheWritePerM float64) error {
	if d == nil {
		return nil
	}
	if inputPerM < 0 || outputPerM < 0 || cacheReadPerM < 0 || cacheWritePerM < 0 {
		return fmt.Errorf("pricing values must be non-negative")
	}
	res, err := d.Exec(`
UPDATE llm_profiles
SET price_input_per_m = $1,
    price_output_per_m = $2,
    price_cache_read_per_m = $3,
    price_cache_write_per_m = $4
WHERE id = $5`, inputPerM, outputPerM, cacheReadPerM, cacheWritePerM, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrLLMProfileNotFound
	}
	return nil
}
