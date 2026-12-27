import { BrowserRouter, Routes, Route } from "react-router-dom";
import Portfolio from "./Portfolio";
import TicTacToe from "./TicTacToe";
import ConnectFour from "./ConnectFour";
import TeslaUI from "./TeslaUI";
import RoboTaxi from "./RoboTaxi";
import AMDS from "./AMDS";
import Frogger from "./frogger/Frogger";
import AtlasBench from "./AtlasBench";
import Tundra from "./Tundra";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Portfolio />} />
        <Route path="/tictactoe" element={<TicTacToe />} />
        <Route path="/connectfour" element={<ConnectFour />} />
        <Route path="/tesla" element={<TeslaUI />} />
        <Route path="/callback" element={<TeslaUI />} />
        <Route path="/robotaxi" element={<RoboTaxi />} />
        <Route path="/mining" element={<AMDS />} />
        <Route path="/crossing" element={<Frogger />} />
        <Route path="/atlas" element={<AtlasBench />} />
        <Route path="/tundra" element={<Tundra />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
