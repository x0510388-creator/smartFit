import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Recovery from "./pages/Recovery";
import Mall from "./pages/Mall";
import AIAssistant from "./pages/AIAssistant";
import Profile from "./pages/Profile";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/recovery" element={<Recovery />} />
        <Route path="/mall" element={<Mall />} />
        <Route path="/ai" element={<AIAssistant />} />
        <Route path="/profile" element={<Profile />} />
      </Routes>
    </Router>
  );
}
