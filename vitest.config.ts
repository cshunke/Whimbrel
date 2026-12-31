import desktop from "./apps/desktop/vite.config";

export default {
  plugins: desktop.plugins,
  resolve: desktop.resolve,
  test: {
    include: ["apps/desktop/src/**/*.test.ts"],
    exclude: ["node_modules/**", "apps/desktop/e2e/**"],
  },
};
