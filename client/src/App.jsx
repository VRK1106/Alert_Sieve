import { NavLink, Route, Routes } from 'react-router-dom';
import Overview from './pages/Overview.jsx';
import Incidents from './pages/Incidents.jsx';
import IncidentDetail from './pages/IncidentDetail.jsx';
import NoisyRules from './pages/NoisyRules.jsx';
import LearnedModel from './pages/LearnedModel.jsx';

export default function App() {
  return (
    <div className="layout">
      <header className="topbar">
        <span className="brand">AlertSieve</span>
        <nav>
          <NavLink to="/" end>Overview</NavLink>
          <NavLink to="/incidents">Incidents</NavLink>
          <NavLink to="/noisy-rules">Noisy rules</NavLink>
          <NavLink to="/learned-model">Learned model</NavLink>
        </nav>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/incidents/:id" element={<IncidentDetail />} />
          <Route path="/noisy-rules" element={<NoisyRules />} />
          <Route path="/learned-model" element={<LearnedModel />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </div>
  );
}
