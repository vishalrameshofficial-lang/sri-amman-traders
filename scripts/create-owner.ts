/**
 * Protected first-owner bootstrap (server CLI only).
 *
 * Usage:
 *   OWNER_NAME="Owner Name" OWNER_EMAIL="owner@example.com" OWNER_PASSWORD="..." npm run setup:owner
 *
 * There is no public HTTP endpoint for owner registration. This script refuses
 * to run if any owner account already exists.
 */
import { createInitialOwner } from "@/lib/owner-setup";
import { prisma } from "@/lib/prisma";

function fail(message: string): never {
  console.error(`\n[setup:owner] ${message}\n`);
  process.exit(1);
}

async function main() {
  const name = process.env.OWNER_NAME ?? "";
  const email = process.env.OWNER_EMAIL ?? "";
  const password = process.env.OWNER_PASSWORD ?? "";

  if (!name.trim() || !email.trim() || !password) {
    fail(
      [
        "Missing owner details.",
        "",
        "Set the following environment variables for this command only:",
        '  OWNER_NAME="Your Name"',
        '  OWNER_EMAIL="owner@example.com"',
        '  OWNER_PASSWORD="<at least 12 characters: upper, lower, digit, special>"',
        "",
        "PowerShell example:",
        '  $env:OWNER_NAME="Your Name"; $env:OWNER_EMAIL="owner@example.com"; $env:OWNER_PASSWORD="..."; npm run setup:owner',
        "Then clear the variables from your shell session (Remove-Item Env:OWNER_PASSWORD, ...).",
      ].join("\n"),
    );
  }

  const user = await createInitialOwner({ name, email, password });
  console.log("\n[setup:owner] Owner account created successfully.");
  console.log(`  Name : ${user.name}`);
  console.log(`  Email: ${user.email}`);
  console.log(`  Role : ${user.role}`);
  console.log("\nSign in at /login. Keep these credentials safe — owner creation is now locked.\n");
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\n[setup:owner] Failed: ${message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
