import { render, screen, fireEvent } from "@testing-library/react";

import FlightDeck from "./FlightDeck";
import { stateAt, comparePlanToTimeline } from "../flight/flightPlan.mjs";

// A small timeline by hand, because this suite is about the controls and the
// comparison card. The playback arithmetic is checked against a real engine
// timeline in src/flight/flightPlan.node-test.mjs.
const SIM = {
  name: "101955 Bennu",
  ship_id: "ion-drifter",
  totals: {
    mission_days: 100,
    delta_v_km_s: 6.995,
    propellant_tons: 60,
    tons: 500,
    revenue_usd: 1000,
    cost_usd: 400,
    profit_usd: 600,
  },
  timeline: [
    { phase: "STANDBY", start_day: 0, end_day: 0, duration_days: 0, propellant_tons_remaining: 60, cargo_tons: 0, note: "Fueled and holding" },
    { phase: "TRANSIT", start_day: 0, end_day: 40, duration_days: 40, propellant_tons_remaining: 30, cargo_tons: 0, note: "Outbound leg" },
    { phase: "EXTRACTING", start_day: 40, end_day: 60, duration_days: 20, propellant_tons_remaining: 30, cargo_tons: 500, note: "Ore to the hold" },
    { phase: "RETURNING", start_day: 60, end_day: 100, duration_days: 40, propellant_tons_remaining: 0, cargo_tons: 500, note: "Return leg, loaded" },
    { phase: "COMPLETE", start_day: 100, end_day: 100, duration_days: 0, propellant_tons_remaining: 0, cargo_tons: 500, note: "Delivered" },
  ],
};

const PLAN = {
  target: { asteroid_id: "101955", name: "101955 Bennu" },
  ship_id: "ion-drifter",
  mission: { delta_v_km_s: 6.995, propellant_tons: 60, tonnage_tons: 500, mission_days: 100 },
  economics: { revenue_usd: 1000, cost_usd: 400, profit_usd: 600 },
};

const FLIGHT = { goal: "Mine 500 tons", plan: PLAN, sim: SIM, frames: SIM.timeline };

function deck(day, extra = {}) {
  const props = {
    flight: FLIGHT,
    state: stateAt(SIM.timeline, day),
    playing: false,
    speed: 10,
    comparison: comparePlanToTimeline(PLAN, SIM),
    details: null,
    onToggle: () => {},
    onScrub: () => {},
    onSpeed: () => {},
    onRestart: () => {},
    onExit: () => {},
    ...extra,
  };
  return render(<FlightDeck {...props} />);
}

test("the deck shows the goal, the target and the day", () => {
  deck(50);
  expect(screen.getByText("Mine 500 tons")).toBeInTheDocument();
  expect(screen.getByText(/101955 Bennu/)).toBeInTheDocument();
  expect(screen.getByText("day 50 of 100")).toBeInTheDocument();
  expect(screen.getByText("EXTRACTING")).toBeInTheDocument();
});

test("the ore readout follows the playhead", () => {
  const empty = deck(20);
  expect(screen.getByText("Ore aboard").parentElement).toHaveTextContent("0 t");
  empty.unmount();

  deck(100);
  expect(screen.getByText("Ore aboard").parentElement).toHaveTextContent("500 t");
});

test("scrubbing and the speed buttons report to the simulator", () => {
  const onScrub = jest.fn();
  const onSpeed = jest.fn();
  deck(10, { onScrub, onSpeed });

  fireEvent.change(screen.getByLabelText("mission day"), { target: { value: "75" } });
  expect(onScrub).toHaveBeenCalledWith(75);

  fireEvent.click(screen.getByRole("button", { name: "100x" }));
  expect(onSpeed).toHaveBeenCalledWith(100);
});

test("the play button offers a replay once the mission has landed", () => {
  deck(100);
  expect(screen.getByRole("button", { name: "replay" })).toBeInTheDocument();
});

test("the closing card only appears at the end, and says the flight matched", () => {
  const mid = deck(50);
  expect(screen.queryByText(/flown as planned/i)).not.toBeInTheDocument();
  mid.unmount();

  deck(100);
  expect(screen.getByText(/flown as planned/i)).toBeInTheDocument();
  expect(screen.getByText("Profit")).toBeInTheDocument();
});

test("a plan that promised more than the flight delivered is shown as a mismatch", () => {
  const lying = { ...PLAN, economics: { ...PLAN.economics, profit_usd: 9_000_000 } };
  deck(100, { comparison: comparePlanToTimeline(lying, SIM) });

  expect(screen.getByText("One figure did not match the plan")).toBeInTheDocument();

  // The promised figure and the flown figure sit side by side in that row, so
  // the gap is on the screen rather than hidden behind the confident number.
  const profitRow = screen.getByText("Profit").closest("tr");
  expect(profitRow).toHaveTextContent("$9,000,000");
  expect(profitRow).toHaveTextContent("$600");
});

test("the speed note says what one second of playback buys", () => {
  deck(0, { speed: 100 });
  expect(screen.getByText(/One second of playback is 100 days/)).toBeInTheDocument();
});
