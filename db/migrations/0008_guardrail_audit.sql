-- Guardrail Audit Ledger (ARTEX Lite v2): append-only record of tool, skill, MCP,
-- scope, budget, and policy decisions.
CREATE TABLE IF NOT EXISTS guardrail_audit (
    id         BIGSERIAL   PRIMARY KEY,
    ts         TIMESTAMPTZ NOT NULL DEFAULT now(),
    task_id    BIGINT      NOT NULL DEFAULT 0,
    agent_lane TEXT        NOT NULL DEFAULT '',
    category   TEXT        NOT NULL,
    action     TEXT        NOT NULL,
    rule_id    TEXT        NOT NULL DEFAULT '',
    tool_name  TEXT        NOT NULL DEFAULT '',
    target     TEXT        NOT NULL DEFAULT '',
    reason     TEXT        NOT NULL DEFAULT '',
    detail     JSONB       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_guardrail_audit_task_id ON guardrail_audit (task_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_guardrail_audit_ts ON guardrail_audit (ts DESC);
CREATE INDEX IF NOT EXISTS idx_guardrail_audit_cat_act ON guardrail_audit (category, action);
