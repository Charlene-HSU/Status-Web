if (!process.env.npm_config_user_agent?.startsWith("pnpm/")) {
  console.error("This workspace requires pnpm.");
  process.exit(1);
}
