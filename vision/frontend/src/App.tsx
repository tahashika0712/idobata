import { Navigate, Outlet, createBrowserRouter } from "react-router-dom";
import AppLayout from "./components/AppLayout";
import PageLayout from "./components/layout/PageLayout";
import { TutorialProvider } from "./components/tutorial/TutorialContext"; // [tahashika]
import { TutorialInvite } from "./components/tutorial/TutorialInvite";
import { TutorialOverlay } from "./components/tutorial/TutorialOverlay";
import { AuthProvider } from "./contexts/AuthContext";
import { MockProvider } from "./contexts/MockContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { usePageScroll } from "./hooks/usePageScroll"; // [tahashika]
import About from "./pages/About";
import DataPage from "./pages/DataPage";
import HowTo from "./pages/HowTo";
import MainPage from "./pages/MainPage";
import MyPage from "./pages/MyPage";
import QuestionDetail from "./pages/QuestionDetail";
import ThemeDetail from "./pages/ThemeDetail";
import Themes from "./pages/Themes";
import Top from "./pages/Top";

function App() {
  usePageScroll();
  // [tahashika] はじめての人向けの体験
  return (
    <TutorialProvider>
      <Outlet />
      <TutorialOverlay />
      <TutorialInvite />
    </TutorialProvider>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <ThemeProvider>
        <AuthProvider>
          <MockProvider>
            <App />
          </MockProvider>
        </AuthProvider>
      </ThemeProvider>
    ),
    children: [
      { index: true, element: <Navigate to="/top" replace /> },
      // [tahashika] 使い方の体験をすぐに始める、人に送るための URL
      {
        path: "tutorial",
        element: <Navigate to="/top?tutorial=1" replace />,
      },
      {
        path: "legacy",
        element: <AppLayout />,
        children: [
          { index: true, element: <MainPage /> },
          { path: "data", element: <DataPage /> },
          { path: "*", element: <Navigate to="/old" replace /> },
        ],
      },
      {
        path: "top",
        element: (
          <PageLayout>
            <Top />
          </PageLayout>
        ),
      },
      {
        path: "about",
        element: (
          <PageLayout>
            <About />
          </PageLayout>
        ),
      },
      {
        path: "howto",
        element: (
          <PageLayout>
            <HowTo />
          </PageLayout>
        ),
      },
      {
        path: "themes",
        element: (
          <PageLayout>
            <Themes />
          </PageLayout>
        ),
      },
      {
        path: "themes/:themeId",
        element: (
          <PageLayout>
            <ThemeDetail />
          </PageLayout>
        ),
      },
      {
        path: "themes/:themeId/questions/:qId",
        element: (
          <PageLayout>
            <QuestionDetail />
          </PageLayout>
        ),
      },
      {
        path: "mypage",
        element: (
          <PageLayout>
            <MyPage />
          </PageLayout>
        ),
      },
    ],
  },
]);

export default App;
