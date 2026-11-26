import FooterGeneral from "./FooterGeneral";

const Footer = () => {
  return (
    <footer className="flex flex-col items-center w-full bg-white rounded-t-[32px] relative z-20">
      {/* 本フォークは非公式運用のため、開発元プロジェクトの紹介・ロゴ・リンク（FooterIdobata / FooterDd2030）は表示しない */}
      <FooterGeneral />
    </footer>
  );
};

export default Footer;
