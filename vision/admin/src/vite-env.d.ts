interface ImportMeta {
  readonly env: {
    readonly VITE_API_BASE_URL: string;
    readonly VITE_PUBLIC_SITE_URL?: string; // [tahashika]
    [key: string]: string | boolean | undefined;
  };
}
