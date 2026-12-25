import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword, validatePasswordStrength } from "@/lib/password";
import { writeAudit } from "@/lib/audit";

export class OwnerSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OwnerSetupError";
  }
}

// Arbitrary constant key for pg_advisory_xact_lock — serialises concurrent owner bootstrap attempts.
const OWNER_SETUP_LOCK_KEY = 918273645;

/**
 * Creates the first (and only) owner account.
 *
 * There is intentionally no HTTP endpoint that calls this: the owner can only
 * be bootstrapped from a trusted server shell via `npm run setup:owner`. It
 * refuses to run once an owner already exists.
 */
export async function createInitialOwner(input: { name: string; email: string; password: string }) {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();

  if (!name) throw new OwnerSetupError("OWNER_NAME is required.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    throw new OwnerSetupError("OWNER_EMAIL must be a valid email address.");
  }
  const passwordError = validatePasswordStrength(input.password);
  if (passwordError) throw new OwnerSetupError(passwordError);

  const existing = await prisma.user.findFirst({ where: { role: "OWNER" }, select: { email: true } });
  if (existing) {
    throw new OwnerSetupError(
      `An owner account already exists (${existing.email}). Owner setup is disabled once an owner exists.`,
    );
  }

  const passwordHash = await hashPassword(input.password);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OWNER_SETUP_LOCK_KEY})`;
    const again = await tx.user.findFirst({ where: { role: "OWNER" }, select: { email: true } });
    if (again) {
      throw new OwnerSetupError(
        `An owner account already exists (${again.email}). Owner setup is disabled once an owner exists.`,
      );
    }
    const duplicateEmail = await tx.user.findUnique({ where: { email } });
    if (duplicateEmail) {
      throw new OwnerSetupError("A user with this email already exists.");
    }

    const user = await tx.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: "OWNER",
        isActive: true,
      },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });

    await writeAudit(tx, {
      userId: user.id,
      action: "OWNER_CREATED",
      entityType: "User",
      entityId: user.id,
      newValue: { name: user.name, email: user.email, role: user.role, source: "CLI" },
    });

    return user;
  });
}

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
