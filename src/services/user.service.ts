import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import {
  EMPLOYEE_DEFAULT_PERMISSIONS,
  PERMISSION_KEYS,
  hasPermission,
  permissionSetFor,
  type PermissionKey,
  type PermissionSet,
  type Role,
} from "@/lib/permissions";
import { employeeCreateSchema, employeeUpdateSchema } from "@/lib/validation";
import type { EmployeeDTO } from "@/types";

type Actor = { id: string; role: Role; permissions: PermissionSet };

const employeeInclude = {
  permission: true,
  sessions: { orderBy: { createdAt: "desc" as const }, take: 1, select: { createdAt: true } },
} satisfies Prisma.UserInclude;

type EmployeeRow = Prisma.UserGetPayload<{ include: typeof employeeInclude }>;

function mapEmployee(user: EmployeeRow): EmployeeDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.sessions[0]?.createdAt.toISOString() ?? null,
    permissions: permissionSetFor(user.role, user.permission),
  };
}

function permissionData(permissions: PermissionSet) {
  return PERMISSION_KEYS.reduce<Record<string, boolean>>((acc, key) => {
    acc[key] = permissions[key];
    return acc;
  }, {});
}

export async function listEmployees(actor: Actor): Promise<EmployeeDTO[]> {
  if (!hasPermission(actor, "canManageEmployees")) {
    throw new ApiError(403, "You do not have permission to view employee accounts.");
  }
  const users = await prisma.user.findMany({
    include: employeeInclude,
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
  return users.map(mapEmployee);
}

export async function createEmployee(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<EmployeeDTO> {
  if (!hasPermission(actor, "canManageEmployees")) {
    throw new ApiError(403, "You do not have permission to create employees.");
  }
  const input = employeeCreateSchema.parse(rawInput);
  const requested = permissionSetFor("EMPLOYEE", { ...EMPLOYEE_DEFAULT_PERMISSIONS, ...(input.permissions ?? {}) });

  // Employees granted employee-management rights cannot grant permissions they don't hold.
  if (actor.role === "EMPLOYEE") {
    for (const key of PERMISSION_KEYS) {
      if (requested[key] && !actor.permissions[key]) {
        throw new ApiError(403, "You cannot grant permissions that you do not have.");
      }
    }
  }

  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ApiError(409, "An account with this email already exists.");
    const user = await tx.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: "EMPLOYEE",
        isActive: true,
        permission: { create: permissionData(requested) },
      },
      include: employeeInclude,
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "EMPLOYEE_CREATED",
      entityType: "User",
      entityId: user.id,
      newValue: { name: user.name, email: user.email, role: user.role, permissions: requested },
      ipAddress: ipAddress ?? null,
    });
    return user;
  });

  return mapEmployee(created);
}

export async function updateEmployee(actor: Actor, id: string, rawInput: unknown, ipAddress?: string | null): Promise<EmployeeDTO> {
  if (!hasPermission(actor, "canManageEmployees")) {
    throw new ApiError(403, "You do not have permission to edit employees.");
  }
  const input = employeeUpdateSchema.parse(rawInput);
  if (
    input.name === undefined &&
    input.email === undefined &&
    input.isActive === undefined &&
    input.password === undefined &&
    input.permissions === undefined
  ) {
    throw new ApiError(422, "No changes were provided.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({ where: { id }, include: employeeInclude });
    if (!target) throw new ApiError(404, "Employee not found.");
    if (target.role === "OWNER") {
      throw new ApiError(403, "Owner accounts cannot be modified from employee management.");
    }
    if (actor.role === "EMPLOYEE" && actor.id === target.id) {
      throw new ApiError(403, "You cannot modify your own account.");
    }

    const currentPermissions = permissionSetFor("EMPLOYEE", target.permission);
    let nextPermissions = currentPermissions;
    if (input.permissions) {
      nextPermissions = permissionSetFor("EMPLOYEE", { ...currentPermissions, ...input.permissions });
      if (actor.role === "EMPLOYEE") {
        for (const key of PERMISSION_KEYS) {
          if (nextPermissions[key] && !actor.permissions[key]) {
            throw new ApiError(403, "You cannot grant permissions that you do not have.");
          }
        }
      }
    }

    if (input.email && input.email !== target.email) {
      const duplicate = await tx.user.findUnique({ where: { email: input.email } });
      if (duplicate) throw new ApiError(409, "An account with this email already exists.");
    }

    const passwordHash = input.password ? await hashPassword(input.password) : undefined;
    const nextActive = input.isActive ?? target.isActive;

    let user: EmployeeRow;
    if (input.permissions) {
      user = await tx.user.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(passwordHash ? { passwordHash } : {}),
          permission: {
            upsert: {
              create: permissionData(nextPermissions),
              update: permissionData(nextPermissions),
            },
          },
        },
        include: employeeInclude,
      });
    } else {
      user = await tx.user.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(passwordHash ? { passwordHash } : {}),
        },
        include: employeeInclude,
      });
    }

    // Deactivating or resetting a password ends existing sessions immediately.
    if (nextActive === false || passwordHash) {
      await tx.session.deleteMany({ where: { userId: id } });
    }

    await writeAudit(tx, {
      userId: actor.id,
      action: nextActive === false && target.isActive ? "EMPLOYEE_DEACTIVATED" : "EMPLOYEE_UPDATED",
      entityType: "User",
      entityId: id,
      oldValue: {
        name: target.name,
        email: target.email,
        isActive: target.isActive,
        permissions: currentPermissions,
      },
      newValue: {
        name: user.name,
        email: user.email,
        isActive: user.isActive,
        permissions: nextPermissions,
        passwordChanged: Boolean(passwordHash),
      },
      ipAddress: ipAddress ?? null,
    });

    return user;
  });

  return mapEmployee(updated);
}

/** Resolve permission keys accepted from the UI (helper for forms). */
export function emptyPermissions(): PermissionSet {
  return { ...EMPLOYEE_DEFAULT_PERMISSIONS };
}

export type { PermissionKey };
