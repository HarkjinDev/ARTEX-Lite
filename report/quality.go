package report

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/Autumn-27/artex/db"
)

// Quality is the proof-strength descriptor of one finding: how far exploitation
// actually reached (PoE), whether the claim was machine-verified, what was tried
// and did not work, why the conclusion still holds, and how many traffic
// exchanges are bound to it as evidence.
//
// The task report and the findings exports render it through the same helpers so
// one finding never says two different things in two deliverables. Deliberate
// design rule: an honest gap (unverified, zero bound traffic, unreported) is
// printed, never silently dropped — a report that hides its own weakness is
// worth less than one that states it.
type Quality struct {
	PoE                   int
	Verification          string
	VerificationNote      string
	ConfidenceRationale   string
	Counterevidence       string
	TrafficCount          int
	RecordID              int64  // standalone findings-table id; 0 = no row
	Report                string // reporter-written detailed report body (Markdown)
	EvidenceVersion       int64  // version of the evidence bound to the row
	ReportEvidenceVersion int64  // evidence version the stored report was written against

	// Missing marks a finding node with no standalone findings row at all: no
	// PoE level, no verification state and no traffic binding was ever recorded.
	// It is distinct from a row that exists and says unverified.
	Missing bool

	// Unavailable marks a lookup that could not be read at all (the row map is
	// nil, i.e. the query failed). It is deliberately a third state: a failed
	// lookup is not evidence about the finding, so it must never be rendered as
	// "no finding record" and never as "unverified".
	Unavailable bool
}

// ReportStale reports whether the stored report predates the evidence it
// describes. Both surfaces ask this one function, so the task report and the
// findings export cannot disagree about the same report.
func (q Quality) ReportStale() bool {
	return reportStale(q.Report, q.EvidenceVersion, q.ReportEvidenceVersion)
}

// reportStale is the predicate behind ReportStale, taking the raw row fields so
// callers holding a db.DBFinding (the export path) ask the same question.
func reportStale(report string, evidenceVersion, reportEvidenceVersion int64) bool {
	return report != "" && evidenceVersion != reportEvidenceVersion
}

// qualityFromRows builds a Quality from the report's single quality lookup,
// keyed by finding node id. A nil map means the lookup itself failed
// (unavailable); an empty map means the task genuinely has no standalone rows.
func qualityFromRows(nodeID int64, rows map[int64]db.FindingQuality) Quality {
	if rows == nil {
		return Quality{Unavailable: true}
	}
	q, ok := rows[nodeID]
	if !ok {
		return Quality{Missing: true}
	}
	return Quality{
		PoE:                   q.PoeLevel,
		Verification:          q.VerificationStatus,
		VerificationNote:      q.VerificationNote,
		ConfidenceRationale:   q.ConfidenceRationale,
		Counterevidence:       q.Counterevidence,
		TrafficCount:          q.TrafficCount,
		RecordID:              q.ID,
		Report:                q.Report,
		EvidenceVersion:       q.EvidenceVersion,
		ReportEvidenceVersion: q.ReportEvidenceVersion,
	}
}

// qualityFromDBFinding builds a Quality from a standalone findings row.
func qualityFromDBFinding(f *db.DBFinding) Quality {
	return Quality{
		PoE:                   f.PoELevel,
		Verification:          f.VerificationStatus,
		VerificationNote:      f.VerificationNote,
		ConfidenceRationale:   f.ConfidenceRationale,
		Counterevidence:       f.Counterevidence,
		TrafficCount:          f.TrafficCount,
		RecordID:              f.ID,
		Report:                f.Report,
		EvidenceVersion:       f.EvidenceVersion,
		ReportEvidenceVersion: f.ReportEvidenceVersion,
	}
}

// qualityBullets renders the proof-strength bullets (record id, PoE level,
// verification state, bound evidence count, verification note). It always emits
// a verification line and always accounts for bound traffic, including the
// honest "nothing bound" case, and ends with a blank line when non-empty.
func qualityBullets(q Quality, alwaysProof, ko bool) string {
	var b strings.Builder
	// A failed lookup is not an absence: say the fields could not be read, and say
	// nothing else. A DB error must never turn into a claim about the finding.
	if q.Unavailable {
		if ko {
			b.WriteString("- **검증 상태**: 알 수 없음 (품질 정보 조회 실패 — 증적 강도 확인 불가)\n\n")
		} else {
			b.WriteString("- **Verification**: unknown (quality lookup failed — proof strength unavailable)\n\n")
		}
		return b.String()
	}
	if q.Missing {
		if ko {
			b.WriteString("- **검증 상태**: 미평가 (취약점 레코드 없음 — 품질 정보 확인 불가)\n\n")
		} else {
			b.WriteString("- **Verification**: not assessed (no finding record — quality fields unavailable)\n\n")
		}
		return b.String()
	}
	if q.RecordID > 0 {
		if ko {
			fmt.Fprintf(&b, "- **취약점 레코드**: #%d\n", q.RecordID)
		} else {
			fmt.Fprintf(&b, "- **Finding record**: #%d\n", q.RecordID)
		}
	}
	if ko {
		fmt.Fprintf(&b, "- **PoE 레벨**: %d\n", q.PoE)
		fmt.Fprintf(&b, "- **검증 상태**: %s\n", verificationLabel(q.Verification, true))
	} else {
		fmt.Fprintf(&b, "- **PoE level**: %d\n", q.PoE)
		fmt.Fprintf(&b, "- **Verification**: %s\n", verificationLabel(q.Verification, false))
	}
	// alwaysProof is true for the task report, which has no traffic section of its own.
	// The findings export passes false: when anything is bound its traffic section
	// already states the count ("bindings: N"), so a bullet would be the same number
	// twice in one document. The empty case is kept either way — that section renders
	// nothing when nothing is bound, and "no evidence was bound" is a finding about
	// the finding, not a duplicate of a count.
	if alwaysProof || q.TrafficCount == 0 {
		if ko {
			if q.TrafficCount > 0 {
				fmt.Fprintf(&b, "- **증적 트래픽**: %d건 연결됨\n", q.TrafficCount)
			} else {
				b.WriteString("- **증적 트래픽**: 연결된 트래픽 증적 없음\n")
			}
		} else {
			if q.TrafficCount > 0 {
				fmt.Fprintf(&b, "- **Proof**: %d bound traffic exchange(s)\n", q.TrafficCount)
			} else {
				b.WriteString("- **Proof**: no bound traffic evidence\n")
			}
		}
	}
	if note := oneLine(q.VerificationNote); note != "" {
		if ko {
			fmt.Fprintf(&b, "- **검증 메모**: %s\n", localizeVerificationNote(note))
		} else {
			fmt.Fprintf(&b, "- **Verification note**: %s\n", note)
		}
	}
	b.WriteString("\n")
	return b.String()
}

// qualityNarrative renders the two prose attestations, each only when it was
// actually written — an absent one produces no heading at all, so a reader can
// never mistake an empty field for an empty claim.
func qualityNarrative(q Quality, ko bool) string {
	if q.Missing || q.Unavailable {
		return ""
	}
	var b strings.Builder
	if s := strings.TrimSpace(q.ConfidenceRationale); s != "" {
		if ko {
			fmt.Fprintf(&b, "**신뢰도 근거**:\n\n%s\n\n", s)
		} else {
			fmt.Fprintf(&b, "**Confidence rationale**:\n\n%s\n\n", s)
		}
	}
	if s := strings.TrimSpace(q.Counterevidence); s != "" {
		if ko {
			fmt.Fprintf(&b, "**반증 자료**:\n\n%s\n\n", s)
		} else {
			fmt.Fprintf(&b, "**Counterevidence**:\n\n%s\n\n", s)
		}
	}
	return b.String()
}

// staleReportNotice is the one warning both surfaces print when the evidence moved
// after the report was written. The task report and the findings export both call
// it, so the two deliverables can never drift on the same claim. It sits next to
// Quality.ReportStale so the predicate and its wording stay together.
func staleReportNotice(stale, ko bool) string {
	if !stale {
		return ""
	}
	if ko {
		return "증거가 변경되어 상세 보고서 갱신이 필요합니다.\n\n"
	}
	return "The evidence has changed; the detailed report needs updating.\n\n"
}

// reportMaxReportBytes caps the detailed report inlined into the task report, so
// one finding cannot dominate a document that also has to list every other one.
const reportMaxReportBytes = 8 << 10

// detailedReport renders the reporter-written body (overview / impact /
// reproduction / evidence / fix), capped, for the task report. heading lets the
// caller keep the document's own structure: the task report uses a bold label
// (it is one block among many findings), the single-finding export uses an H2 so
// the body stays a section like its siblings. Nothing is rendered when the body
// was never written.
func detailedReport(body, heading string) string {
	return detailedReportLimit(body, heading, reportMaxReportBytes, false)
}

func detailedReportLocalized(body, heading string, ko bool) string {
	return detailedReportLimit(shiftReportHeadings(body, 4), heading, reportMaxReportBytes, ko)
}

// detailedReportFull renders the same body uncapped. The findings export is the
// canonical per-finding document, so it must never silently shorten the report.
func detailedReportFull(body, heading string) string {
	return detailedReportLimit(body, heading, 0, false)
}

func detailedReportLimit(body, heading string, limit int, ko bool) string {
	s := strings.TrimSpace(body)
	if s == "" {
		return ""
	}
	if limit > 0 && len(s) > limit {
		cut := s[:limit]
		for len(cut) > 0 && !utf8.ValidString(cut) {
			cut = cut[:len(cut)-1] // never split a rune
		}
		cut = strings.TrimSpace(cut)
		// Rune safety is not enough: a cut inside an open ``` fence would swallow the
		// truncation note — and every section after it, other findings included — into
		// the stale code block. Close the fence before the note so the rest of the
		// document still parses as the document.
		if unbalancedFence(cut) {
			cut += "\n```"
		}
		if ko {
			return heading + "\n\n" + cut +
				fmt.Sprintf("\n\n_상세 보고서가 %d KiB에서 잘렸습니다. 전체 내용은 취약점 상세 화면에서 확인하세요._\n\n", limit>>10)
		}
		return heading + "\n\n" + cut +
			fmt.Sprintf("\n\n_Detailed report truncated at %d KiB; read the full text from the finding record._\n\n", limit>>10)
	}
	return heading + "\n\n" + s + "\n\n"
}

// shiftReportHeadings downshifts ATX Markdown headings in body so the shallowest
// heading starts at minTargetLevel (e.g. 4 = "####"), preventing inlined detailed
// reports from competing visually with the enclosing "### **N. [SEV] Title**"
// finding heading. Lines inside fenced code blocks (```) are left untouched.
// If the reporter emitted a redundant top-level title heading right before a
// standard "### 개요" / "### Overview" section, it is stripped first so subsection
// depth stays uniform across all findings.
func shiftReportHeadings(body string, minTargetLevel int) string {
	s := strings.TrimSpace(body)
	if s == "" {
		return ""
	}
	lines := stripLeadingDuplicateTitle(strings.Split(s, "\n"))
	minLevel := 0
	inFence := false
	for _, line := range lines {
		trimmed := strings.TrimLeft(line, " \t")
		if strings.HasPrefix(trimmed, "```") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		if lvl := atxHeadingLevel(trimmed); lvl > 0 && (minLevel == 0 || lvl < minLevel) {
			minLevel = lvl
		}
	}
	if minLevel == 0 || minLevel >= minTargetLevel {
		return s
	}
	delta := minTargetLevel - minLevel
	inFence = false
	for i, line := range lines {
		trimmed := strings.TrimLeft(line, " \t")
		if strings.HasPrefix(trimmed, "```") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		if lvl := atxHeadingLevel(trimmed); lvl > 0 {
			newLvl := lvl + delta
			if newLvl > 6 {
				newLvl = 6
			}
			prefix := line[:len(line)-len(trimmed)]
			lines[i] = prefix + strings.Repeat("#", newLvl) + trimmed[lvl:]
		}
	}
	return strings.Join(lines, "\n")
}

func atxHeadingLevel(trimmed string) int {
	n := 0
	for n < len(trimmed) && n < 6 && trimmed[n] == '#' {
		n++
	}
	if n == 0 || n >= len(trimmed) || (trimmed[n] != ' ' && trimmed[n] != '\t') {
		return 0
	}
	return n
}

func stripLeadingDuplicateTitle(lines []string) []string {
	if len(lines) < 2 {
		return lines
	}
	first := strings.TrimSpace(lines[0])
	lvl := atxHeadingLevel(first)
	if lvl != 1 && lvl != 2 {
		return lines
	}
	titleText := strings.ToLower(strings.TrimSpace(first[lvl:]))
	switch titleText {
	case "overview", "개요", "summary", "요약", "impact", "영향도", "evidence", "증적", "reproduction", "재현 단계":
		return lines
	}
	// Only strip if the very next non-empty line is a deeper standard Overview/개요 heading.
	for i := 1; i < len(lines); i++ {
		t := strings.TrimSpace(lines[i])
		if t == "" {
			continue
		}
		nextLvl := atxHeadingLevel(t)
		if nextLvl > lvl {
			nextText := strings.ToLower(strings.TrimSpace(t[nextLvl:]))
			if nextText == "개요" || nextText == "overview" {
				return lines[i:]
			}
		}
		break
	}
	return lines
}

// localizeVerificationNote translates standard system-generated verification notes
// from server/finding_verification.go into Korean for Korean Markdown reports.
func localizeVerificationNote(note string) string {
	switch note {
	case "no proof traffic bound":
		return "연결된 트래픽 증적 없음"
	case "no evidence quotes provided":
		return "증적 인용문 미제공"
	case "evidence quote too short":
		return "증적 인용문이 너무 짧음"
	case "non-text evidence":
		return "비텍스트 증적(바이너리 응답)"
	case "quote not found within read cap of bound evidence":
		return "증적 읽기 한도 내에서 인용문을 찾지 못함"
	}
	if strings.HasPrefix(note, "POE L") && strings.HasSuffix(note, " below L3") {
		lvl := strings.TrimSuffix(strings.TrimPrefix(note, "POE L"), " below L3")
		return fmt.Sprintf("PoE L%s (자동 검증 기준 L3 미만)", lvl)
	}
	if rest, ok := strings.CutPrefix(note, "quote not found in bound evidence: "); ok {
		return "연결된 증적에서 인용문을 찾지 못함: " + rest
	}
	if rest, ok := strings.CutPrefix(note, "binding read error: "); ok {
		return "증적 바인딩 조회 오류: " + rest
	}
	if rest, ok := strings.CutPrefix(note, "evidence body unreadable: "); ok {
		return "증적 본문 읽기 오류: " + rest
	}
	return note
}

// unbalancedFence reports whether s ends inside an open fenced code block, i.e.
// whether it holds an odd number of fence delimiters. A delimiter is a line whose
// first non-space content is ``` — an opening fence with an info string and a bare
// closing fence both count, which is exactly what a Markdown renderer pairs up.
func unbalancedFence(s string) bool {
	fences := 0
	for _, line := range strings.Split(s, "\n") {
		if strings.HasPrefix(strings.TrimLeft(line, " \t"), "```") {
			fences++
		}
	}
	return fences%2 == 1
}

// verificationLabel renders a verification state for a human-readable document.
// The five labels match the ones the web UI already shows for the same values; an
// unrecognised value is printed verbatim instead of hidden, so a new state can
// never silently disappear from a report.
func verificationLabel(s string, ko bool) string {
	switch s {
	case "", db.VerificationUnverified:
		if ko {
			return "미검증"
		}
		return "Unverified"
	case db.VerificationVerified:
		if ko {
			return "검증됨"
		}
		return "Verified"
	case db.VerificationBlocked:
		if ko {
			return "차단됨"
		}
		return "Blocked"
	case db.VerificationNotAssessed:
		if ko {
			return "미평가"
		}
		return "Not assessed"
	case db.VerificationFalsePositive:
		if ko {
			return "오탐"
		}
		return "False positive"
	}
	return s
}

// oneLine collapses a note onto a single line so it can sit inside a bullet.
func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}
