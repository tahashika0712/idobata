import React from "react";
import { Route, BrowserRouter as Router, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import Header from "./components/layout/Header";
import MainContent from "./components/layout/MainContent";
import Sidebar from "./components/layout/Sidebar";
import { AuthProvider } from "./contexts/AuthContext";
import AccessSettings from "./pages/AccessSettings"; // [tahashika]
import AiModelSettings from "./pages/AiModelSettings"; // [tahashika]
import AiUsage from "./pages/AiUsage"; // [tahashika]
import Dashboard from "./pages/Dashboard";
import ErrorMonitor from "./pages/ErrorMonitor"; // [tahashika]
import Login from "./pages/Login";
import SiteConfigEdit from "./pages/SiteConfigEdit";
import ThemeClustering from "./pages/ThemeClustering";
import ThemeCreate from "./pages/ThemeCreate";
import ThemeEdit from "./pages/ThemeEdit";
import ThemeEmbedding from "./pages/ThemeEmbedding";
import ThemeList from "./pages/ThemeList";
import ThemeVectorSearch from "./pages/ThemeVectorSearch";
import UsageStats from "./pages/UsageStats"; // [tahashika]

const App: React.FC = () => {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <div className="flex flex-col h-dvh">
                  <Header />
                  <div className="flex flex-1 overflow-hidden">
                    <Sidebar />
                    <MainContent>
                      <Routes>
                        <Route path="/" element={<Dashboard />} />
                        <Route path="/themes" element={<ThemeList />} />
                        <Route path="/themes/new" element={<ThemeCreate />} />
                        <Route
                          path="/themes/:themeId"
                          element={<ThemeEdit />}
                        />
                        <Route
                          path="/themes/:themeId/embeddings"
                          element={<ThemeEmbedding />}
                        />
                        <Route
                          path="/themes/:themeId/vector-search"
                          element={<ThemeVectorSearch />}
                        />
                        <Route
                          path="/themes/:themeId/clustering"
                          element={<ThemeClustering />}
                        />
                        <Route
                          path="/siteConfig/edit"
                          element={<SiteConfigEdit />}
                        />
                        {/* [tahashika] */}
                        <Route
                          path="/ai-models"
                          element={<AiModelSettings />}
                        />
                        <Route path="/access" element={<AccessSettings />} />
                        <Route path="/errors" element={<ErrorMonitor />} />
                        <Route path="/usage" element={<UsageStats />} />
                        <Route path="/ai-usage" element={<AiUsage />} />
                      </Routes>
                    </MainContent>
                  </div>
                </div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </Router>
    </AuthProvider>
  );
};

export default App;
