import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Frogger from "./Frogger";

// jsdom has no WebGL, so mounting this exercises the failure path rather than
// the game. That is worth a test on its own: it is what a visitor on a locked
// down browser or a machine with blacklisted drivers actually gets, and the
// page has to say so instead of showing a blank rectangle or throwing.
//
// getContext is stubbed rather than left to jsdom. Left alone jsdom prints its
// own "not implemented" stack through console.error on every render, which is
// noise that would hide a real error appearing later; and saying "no context"
// here states the premise of the test instead of relying on the environment
// to happen to lack one.
let realGetContext;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
});
test("without WebGL the page explains itself instead of breaking", () => {
  render(
    <MemoryRouter>
      <Frogger />
    </MemoryRouter>,
  );
  expect(screen.getByText(/needs WebGL/i)).toBeInTheDocument();
});

test("the chrome still renders when the board cannot", () => {
  render(
    <MemoryRouter>
      <Frogger />
    </MemoryRouter>,
  );
  // The three difficulties are the claim the page makes about the opponent,
  // so they have to survive a dead canvas.
  for (const label of ["Cautious", "Sharp", "Perfect"]) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  expect(screen.getByText("Crossing")).toBeInTheDocument();
  expect(screen.getByText(/space.time search/i)).toBeInTheDocument();
  // And the pad is in the document even on a desktop, because CSS decides
  // whether to show it and a touch device must never arrive without it.
  expect(screen.getAllByRole("button", { name: /^(Up|Down|Left|Right)$/ })).toHaveLength(4);
});
