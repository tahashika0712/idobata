import type { ReactNode } from "react";
import Header from "./Header";
import Footer from "./footer/Footer";

interface PageLayoutProps {
  children: ReactNode;
}

const PageLayout = ({ children }: PageLayoutProps) => {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      {/* [tahashika] 本文が短くても、右のチャット欄（最低 360px）が収まるようにする */}
      <main className="flex-grow relative xl:min-h-[360px]">{children}</main>
      <Footer />
    </div>
  );
};

export default PageLayout;
