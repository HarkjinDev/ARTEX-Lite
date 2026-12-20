-- Native in-process OpenTelemetry-compatible spans for ARTEX Lite Observability (Step 2).
CREATE TABLE IF NOT EXISTS obs_spans (
    id             BIGSERIAL PRIMARY KEY,
    trace_id       TEXT NOT NULL,
    span_id        TEXT NOT NULL,
    parent_span_id TEXT NOT NULL DEFAULT '',
    task_id        BIGINT NOT NULL DEFAULT 0,
    intent_id      BIGINT NOT NULL DEFAULT 0,
    session_id     TEXT NOT NULL DEFAULT '',
    agent_lane     TEXT NOT NULL DEFAULT '',
    kind           TEXT NOT NULL,
    name           TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'ok',
    start_ts       TIMESTAMPTZ NOT NULL,
    end_ts         TIMESTAMPTZ NOT NULL,
    duration_ms    INT NOT NULL DEFAULT 0,
    attrs          JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_obs_spans_trace ON obs_spans (trace_id, start_ts);
CREATE INDEX IF NOT EXISTS idx_obs_spans_task ON obs_spans (task_id, start_ts DESC);
CREATE INDEX IF NOT EXISTS idx_obs_spans_start ON obs_spans (start_ts DESC);
