import React from "react";

interface MainContentProps {
  children: React.ReactNode;
}

const MainContent: React.FC<MainContentProps> = ({ children }) => {
  return (
    <main className="flex-1 min-w-0 p-4 md:p-6 overflow-auto">
      <div className="max-w-7xl mx-auto">{children}</div>
    </main>
  );
};

export default MainContent;
