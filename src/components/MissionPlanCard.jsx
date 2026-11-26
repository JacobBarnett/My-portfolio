/**
 * The plan the agent landed on.
 *
 * Every number here is a button. Pressing it scrolls the tool call that produced
 * it into view and flashes it. A number the agent did not source renders with an
 * unverified marker instead, which is the whole design principle made visible:
 * if a figure cannot be traced back to the engine, the page says so rather than
 * presenting it as fact.
 */
export default function MissionPlanCard({ plan, rows, text, comparison, onTrace }) {
  if (!plan) {
    return (
      <div className="mc-plan mc-plan-empty">
        <div className="mc-plan-title">No plan yet</div>
        <p className="mc-plan-note">
          {text
            ? "The agent finished without a plan block. Its closing words are below."
            : "Give it a goal and it will plan one."}
        </p>
        {text && <p className="mc-plan-prose">{text}</p>}
      </div>
    );
  }

  const byPath = new Map((rows ?? []).map((r) => [r.path, r]));
  const untraced = (rows ?? []).filter((r) => r.status === "untraced");

  const Num = ({ path, format = (v) => v, fallback = "n/a" }) => {
    const row = byPath.get(path);
    const raw = read(plan, path);
    if (raw == null) return <span className="mc-num-missing">{fallback}</span>;
    const value = format(raw);
    if (!row || row.status === "untraced") {
      return (
        <span className="mc-num mc-num-untraced" title="No tool call backs this number">
          {value}
          <span className="mc-unverified">unverified</span>
        </span>
      );
    }
    if (row.status === "stated") {
      return (
        <span className="mc-num mc-num-stated" title="This came from your own request">
          {value}
          <span className="mc-stated">yours</span>
        </span>
      );
    }
    return (
      <button
        className="mc-num mc-num-traced"
        onClick={() => onTrace?.(row.call_id)}
        title={"From " + row.tool + ". Press to see the call."}
      >
        {value}
        <span className="mc-source">{row.tool}</span>
      </button>
    );
  };

  const infeasible = plan.feasible === false;

  return (
    <div className={"mc-plan" + (infeasible ? " mc-plan-infeasible" : "")}>
      <div className="mc-plan-head">
        <div>
          <div className="mc-plan-kicker">{infeasible ? "Cannot be flown" : "Mission plan"}</div>
          <div className="mc-plan-title">
            {infeasible
              ? "Not possible with this fleet"
              : (plan.target?.name ?? plan.target?.asteroid_id ?? "target") +
                "  with  " +
                (plan.ship_id ?? "ship")}
          </div>
        </div>
        {untraced.length > 0 && (
          <div className="mc-plan-warn">
            {untraced.length === 1
              ? "1 number has no source"
              : untraced.length + " numbers have no source"}
          </div>
        )}
      </div>

      {infeasible ? (
        <>
          <div className="mc-figures">
            <Figure label="You asked for">
              <Num path="requested_tons" format={(v) => v.toLocaleString("en-US") + " t"} />
            </Figure>
            <Figure label="Stopped by">{pretty(plan.blocking_constraint)}</Figure>
            <Figure label="Largest hold in the fleet">
              <Num path="largest_hold_in_fleet_tons" format={(v) => v.toLocaleString("en-US") + " t"} />
            </Figure>
            <Figure label="Then stopped by">{pretty(plan.second_constraint)}</Figure>
          </div>

          {plan.closest_achievable && (
            <div className="mc-closest">
              <div className="mc-plan-kicker">Closest thing that can be flown</div>
              <div className="mc-figures">
                <Figure label="Haul">
                  <Num
                    path="closest_achievable.tonnage_tons"
                    format={(v) => v.toLocaleString("en-US") + " t"}
                  />
                </Figure>
                <Figure label="Profit">
                  <Num path="closest_achievable.profit_usd" format={money} />
                </Figure>
                <Figure label="Mission">
                  <Num path="closest_achievable.mission_days" format={(v) => v + " days"} />
                </Figure>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mc-figures">
            <Figure label="Delta v">
              <Num path="mission.delta_v_km_s" format={(v) => v + " km/s"} />
            </Figure>
            <Figure label="Propellant">
              <Num path="mission.propellant_tons" format={(v) => v.toLocaleString("en-US") + " t"} />
            </Figure>
            <Figure label="Haul">
              <Num path="mission.tonnage_tons" format={(v) => v.toLocaleString("en-US") + " t"} />
            </Figure>
            <Figure label="Mission length">
              <Num path="mission.mission_days" format={(v) => v + " days"} />
            </Figure>
          </div>

          <div className="mc-figures mc-figures-money">
            <Figure label="Revenue">
              <Num path="economics.revenue_usd" format={money} />
            </Figure>
            <Figure label="Cost">
              <Num path="economics.cost_usd" format={money} />
            </Figure>
            <Figure label="Profit" strong>
              <Num path="economics.profit_usd" format={money} />
            </Figure>
          </div>

          {plan.target?.why_this_one && (
            <p className="mc-plan-prose">{plan.target.why_this_one}</p>
          )}
        </>
      )}

      {comparison && <ComparisonTable comparison={comparison} onTrace={onTrace} />}

      {Array.isArray(plan.risks) && plan.risks.length > 0 && (
        <div className="mc-risks">
          <div className="mc-plan-kicker">Risks the agent named</div>
          <ul>
            {plan.risks.map((r, i) => (
              <li key={i}>{typeof r === "string" ? r : JSON.stringify(r)}</li>
            ))}
          </ul>
        </div>
      )}

      {text && <p className="mc-plan-prose mc-plan-closing">{stripFences(text)}</p>}
    </div>
  );
}

/** The candidates the agent costed, as the engine returned them. */
function ComparisonTable({ comparison, onTrace }) {
  const rows = (comparison.output?.candidates ?? []).filter((r) => !r.error);
  if (rows.length === 0) return null;
  const best = comparison.output?.best_by_profit;

  return (
    <div className="mc-compare">
      <div className="mc-compare-head">
        <span className="mc-plan-kicker">Candidates costed</span>
        <button className="mc-compare-src" onClick={() => onTrace?.(comparison.id)}>
          from compare_candidates
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Object</th>
            <th>Class</th>
            <th className="mc-r">Delta v</th>
            <th className="mc-r">Days</th>
            <th className="mc-r">Propellant</th>
            <th className="mc-r">Profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.asteroid_id}
              className={
                (r.asteroid_id === best ? "mc-row-best " : "") + (r.feasible ? "" : "mc-row-out")
              }
            >
              <td>
                {r.name ?? r.asteroid_id}
                {r.asteroid_id === best && <span className="mc-pick">picked</span>}
              </td>
              <td>
                {r.composition_class}
                <span className="mc-src-tag">{shortSource(r.composition_source)}</span>
              </td>
              <td className="mc-r">{r.delta_v_km_s}</td>
              <td className="mc-r">{r.mission_days}</td>
              <td className="mc-r">{r.propellant_tons}</td>
              <td className={"mc-r " + (r.profit_usd > 0 ? "mc-pos" : "mc-neg")}>
                {r.feasible ? money(r.profit_usd) : pretty(r.binding_constraint)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Figure({ label, children, strong }) {
  return (
    <div className={"mc-figure" + (strong ? " mc-figure-strong" : "")}>
      <div className="mc-figure-label">{label}</div>
      <div className="mc-figure-value">{children}</div>
    </div>
  );
}

function read(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const money = (n) =>
  n == null ? "n/a" : (n < 0 ? "minus $" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");

const pretty = (s) => (typeof s === "string" ? s.replace(/_/g, " ") : String(s ?? "unknown"));

const shortSource = (s) =>
  s === "spectral_taxonomy" ? "measured" : s === "albedo_inference" ? "inferred" : "assumed";

/** The closing words, without the JSON block the card already renders. */
const stripFences = (t) =>
  typeof t === "string" ? t.replace(/```[\s\S]*?```/g, "").trim() : "";
