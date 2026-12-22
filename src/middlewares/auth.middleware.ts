import type { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import mongoose from "mongoose";
import { env } from "../config/env.js";

export type UserRole = "CUSTOMER" | "OPERATOR" | "ADMIN";

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const VALID_ROLES = new Set<UserRole>(["CUSTOMER", "OPERATOR", "ADMIN"]);

const jwks = createRemoteJWKSet(new URL(`${env.BETTER_AUTH_URL}/api/auth/jwks`));

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && VALID_ROLES.has(value as UserRole);
}

export async function verifyJWT(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      message: "Unauthorized: Missing bearer token",
      data: null,
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({
      success: false,
      message: "Unauthorized: Empty bearer token",
      data: null,
    });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: env.BETTER_AUTH_URL,
      audience: env.BETTER_AUTH_URL,
    });

    const id = typeof payload.id === "string" ? payload.id : payload.sub;
    const email = typeof payload.email === "string" ? payload.email : undefined;
    const role = payload.role;

    if (!id || !email || !isUserRole(role)) {
      res.status(401).json({
        success: false,
        message: "Unauthorized: Invalid token claims",
        data: null,
      });
      return;
    }

    const db = mongoose.connection.db;
    if (db) {
      const userFilter = mongoose.Types.ObjectId.isValid(id)
        ? { $or: [{ _id: new mongoose.Types.ObjectId(id) }, { id }] }
        : { id };
      const dbUser = await db
        .collection<{ isActive?: boolean }>("user")
        .findOne(userFilter, { projection: { isActive: 1 } });

      if (!dbUser) {
        res.status(401).json({
          success: false,
          message: "Unauthorized: Account no longer exists",
          data: null,
        });
        return;
      }

      if (dbUser.isActive === false) {
        res.status(403).json({
          success: false,
          message: "Forbidden: Account is deactivated",
          data: null,
        });
        return;
      }
    }

    req.user = { id, email, role };
    next();
  } catch (error) {
    console.error("JWT verification failed:", error instanceof Error ? error.message : "unknown");
    res.status(401).json({
      success: false,
      message: "Unauthorized: Invalid or expired token",
      data: null,
    });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
        data: null,
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: "Forbidden: Insufficient permissions",
        data: null,
      });
      return;
    }

    next();
  };
}
