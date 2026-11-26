import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import MissionControl from "./MissionControl";
import MissionPlanCard from "./components/MissionPlanCard";

// Mission Control itself only needs to be checked for mounting here. The loop
// it drives is covered by the node tests, which run the real wasm tools; jsdom
// has no WebGL and no wasm fetch, so a full run does not belong in this suite.
test("Mission Control mounts with its presets and its meters", () => {
  render(
    <MemoryRouter>
      <MissionControl />
    </MemoryRouter>,
  );
  expect(screen.getByText("Mission Control")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /plan this mission/i })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /ten thousand tons/i })).toBeInTheDocument();
  expect(screen.getByText(/of 24/)).toBeInTheDocument();
});

// This is the design principle as a test. A number the agent sourced is a button
// that points at the call behind it. A number it did not source is marked
// unverified rather than being shown as fact.
describe("provenance in the plan card", () => {
  const plan = {
    target: { asteroid_id: "101955", name: "101955 Bennu" },
    ship_id: "ion-drifter",
    mission: { delta_v_km_s: 6.995, propellant_tons: 60.2, tonnage_tons: 500, mission_days: 539 },
    economics: { revenue_usd: 1000, cost_usd: 400, profit_usd: 600 },
    sources: {
      "mission.delta_v_km_s": "calculate_transfer",
      "mission.propellant_tons": "calculate_transfer",
      "mission.tonnage_tons": "user_goal",
      "economics.revenue_usd": "estimate_profit",
      "economics.cost_usd": "estimate_profit",
      "economics.profit_usd": "estimate_profit",
      // mission.mission_days is deliberately absent.
    },
  };

  const events = [
    { type: "tool_call_finished", id: "t1", name: "calculate_transfer", output: {} },
    { type: "tool_call_finished", id: "t2", name: "estimate_profit", output: {} },
  ];

  // The real tracer, not a stand-in, so the card and the checker cannot drift.
  const { traceNumbers } = require("./agent/loop.mjs");

  test("a sourced number names its tool and reports the call when pressed", () => {
    const onTrace = jest.fn();
    render(
      <MissionPlanCard plan={plan} rows={traceNumbers(plan, events)} onTrace={onTrace} />,
    );

    // Two figures come from calculate_transfer; either one proves the point.
    const buttons = screen.getAllByTitle(/From calculate_transfer/);
    fireEvent.click(buttons[0]);
    expect(onTrace).toHaveBeenCalledWith("t1");
  });

  test("a number with no source is marked unverified and the card says how many", () => {
    render(<MissionPlanCard plan={plan} rows={traceNumbers(plan, events)} onTrace={() => {}} />);

    expect(screen.getByText("unverified")).toBeInTheDocument();
    expect(screen.getByText("1 number has no source")).toBeInTheDocument();
  });

  test("a number the operator supplied is labelled as theirs, not as unverified", () => {
    render(<MissionPlanCard plan={plan} rows={traceNumbers(plan, events)} onTrace={() => {}} />);
    expect(screen.getByText("yours")).toBeInTheDocument();
  });

  test("a number whose tool failed in this run counts as unverified", () => {
    const failed = [
      { type: "tool_call_finished", id: "t1", name: "calculate_transfer", output: {} },
      {
        type: "tool_call_finished",
        id: "t2",
        name: "estimate_profit",
        error: "insufficient_propellant",
        output: {},
      },
    ];
    render(<MissionPlanCard plan={plan} rows={traceNumbers(plan, failed)} onTrace={() => {}} />);
    expect(screen.getByText("4 numbers have no source")).toBeInTheDocument();
  });
});

// When a live run cannot happen, the page has to offer the thing that still
// works rather than leaving a code on the screen. This drives the real loop
// with a failing server.
describe("when the live path is unavailable", () => {
  const realFetch = global.fetch;

  afterEach(() => {
    global.fetch = realFetch;
  });

  function withServer(status, json) {
    global.fetch = jest.fn(async () => ({ status, json: async () => json }));
  }

  test("a missing key offers a recorded run and a scripted run", async () => {
    withServer(500, {
      error: "missing_api_key",
      hint: "ANTHROPIC_API_KEY is not set on the server.",
      recorded_runs_available: true,
    });

    render(
      <MemoryRouter>
        <MissionControl />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /plan this mission/i }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /play the recorded run instead/i })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /run it scripted/i })).toBeInTheDocument();
    expect(screen.getByText("missing_api_key")).toBeInTheDocument();
  });

  test("a capped day says which cap and points at the recording", async () => {
    withServer(429, {
      error: "daily_cap_reached",
      limit: "usd",
      spent_usd: 5.2,
      cap_usd: 5,
      hint: "The live demo has spent its budget for today.",
      recorded_runs_available: true,
    });

    render(
      <MemoryRouter>
        <MissionControl />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /plan this mission/i }));

    await waitFor(() => expect(screen.getByText("daily_cap_reached")).toBeInTheDocument());
    expect(screen.getByText(/used its dollar budget for today/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /play the recorded run instead/i }),
    ).toBeInTheDocument();
  });
});

test("each run mode explains itself before it is used", () => {
  render(
    <MemoryRouter>
      <MissionControl />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "recorded" }));
  expect(screen.getByText(/plays back the event log of a run that already happened/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "scripted" }));
  expect(screen.getByText(/no model and no API call/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "live model" }));
  expect(screen.queryByText(/plays back the event log/i)).not.toBeInTheDocument();
});
