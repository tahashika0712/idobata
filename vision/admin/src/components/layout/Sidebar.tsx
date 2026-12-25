import React from "react";
import NavList from "./NavList"; // [tahashika]

const Sidebar: React.FC = () => {
  return (
    // [tahashika] スマホではヘッダーの「メニュー」に出す
    <aside className="hidden md:block w-64 shrink-0 bg-background shadow-sm h-full">
      <nav className="mt-5 px-2">
        <NavList />
      </nav>
    </aside>
  );
};

export default Sidebar;
