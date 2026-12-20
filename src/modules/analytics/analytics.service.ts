import mongoose from "mongoose";
import { AppError } from "../../middlewares/error.middleware.js";
import { Payment } from "../payment/payment.model.js";
import { CollectionRequest } from "../request/request.model.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

interface StatusAggRow {
  _id: string;
  count: number;
}

interface WeightTotalRow {
  total: number;
}

interface RevenueTotalRow {
  total: number;
}

interface MonthlyRequestRow {
  _id: string;
  requests: number;
}

interface MonthlyRevenueRow {
  _id: string;
  revenue: number;
}

interface CategoryWeightRow {
  _id: string;
  weightKg: number;
}

interface RecyclingSplitRow {
  recycled: number;
  nonRecycled: number;
}

interface AreaStatsRow {
  _id: mongoose.Types.ObjectId;
  areaName: string;
  city: string;
  requests: number;
  weightKg: number;
}

interface CenterPerformanceRow {
  _id: mongoose.Types.ObjectId;
  centerName: string;
  city: string;
  processedItems: number;
  recycledWeightKg: number;
}

export async function getCustomerAnalytics(customerId: string) {
  const [statusRows, weightRows, paidRows, recentRequests] = await Promise.all([
    CollectionRequest.aggregate<StatusAggRow>([
      { $match: { customerId } },
      { $group: { _id: "$requestStatus", count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<WeightTotalRow>([
      { $match: { customerId } },
      { $unwind: "$items" },
      { $match: { "items.actualWeightKg": { $ne: null } } },
      { $group: { _id: null, total: { $sum: "$items.actualWeightKg" } } },
    ]),
    Payment.aggregate<RevenueTotalRow>([
      { $match: { customerId, status: "PAID" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    CollectionRequest.find({ customerId })
      .populate("serviceAreaId", "name city")
      .sort({ createdAt: -1 })
      .limit(5),
  ]);

  const statusMap = new Map<string, number>();
  let totalRequests = 0;
  for (const row of statusRows) {
    statusMap.set(row._id, row.count);
    totalRequests += row.count;
  }

  const pendingRequests =
    (statusMap.get("REQUESTED") ?? 0) +
    (statusMap.get("APPROVED") ?? 0) +
    (statusMap.get("AWAITING_PAYMENT") ?? 0);
  const scheduledRequests = statusMap.get("SCHEDULED") ?? 0;
  const completedRequests = statusMap.get("COMPLETED") ?? 0;

  return {
    summary: {
      totalRequests,
      pendingRequests,
      scheduledRequests,
      completedRequests,
      totalWasteCollected: round2(weightRows[0]?.total ?? 0),
      totalAmountPaid: round2(paidRows[0]?.total ?? 0),
    },
    statusOverview: statusRows.map((row) => ({
      status: row._id,
      count: row.count,
    })),
    recentRequests,
  };
}

export async function getOperatorAnalytics(operatorId: string) {
  const [statusRows, categoryRows, weightRows] = await Promise.all([
    CollectionRequest.aggregate<StatusAggRow>([
      { $match: { operatorId } },
      { $group: { _id: "$requestStatus", count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<CategoryWeightRow>([
      { $match: { operatorId } },
      { $unwind: "$items" },
      { $match: { "items.actualWeightKg": { $ne: null } } },
      {
        $group: {
          _id: "$items.categoryName",
          weightKg: { $sum: "$items.actualWeightKg" },
        },
      },
      { $sort: { weightKg: -1 } },
    ]),
    CollectionRequest.aggregate<WeightTotalRow>([
      { $match: { operatorId } },
      { $unwind: "$items" },
      { $match: { "items.actualWeightKg": { $ne: null } } },
      { $group: { _id: null, total: { $sum: "$items.actualWeightKg" } } },
    ]),
  ]);

  const statusMap = new Map<string, number>();
  let totalAssigned = 0;
  for (const row of statusRows) {
    statusMap.set(row._id, row.count);
    totalAssigned += row.count;
  }

  return {
    summary: {
      totalAssigned,
      newAssigned: statusMap.get("APPROVED") ?? 0,
      scheduled: statusMap.get("SCHEDULED") ?? 0,
      collected:
        (statusMap.get("COLLECTED") ?? 0) +
        (statusMap.get("AWAITING_PAYMENT") ?? 0) +
        (statusMap.get("PAID") ?? 0),
      completed: statusMap.get("COMPLETED") ?? 0,
      totalCollectedWeight: round2(weightRows[0]?.total ?? 0),
    },
    statusOverview: statusRows.map((row) => ({
      status: row._id,
      count: row.count,
    })),
    categoryDistribution: categoryRows.map((row) => ({
      category: row._id,
      weightKg: round2(row.weightKg),
    })),
  };
}

export async function getAdminAnalytics() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError("Database connection not ready", 500);
  }

  const [
    totalCustomers,
    totalOperators,
    statusRows,
    weightTotalRows,
    recyclingSplitRows,
    revenueTotalRows,
    monthlyRequestRows,
    monthlyRevenueRows,
    categoryWasteRows,
    areaStatsRows,
    centerPerfRows,
  ] = await Promise.all([
    db.collection("user").countDocuments({ role: "CUSTOMER" }),
    db.collection("user").countDocuments({ role: "OPERATOR" }),
    CollectionRequest.aggregate<StatusAggRow>([
      { $group: { _id: "$requestStatus", count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<WeightTotalRow>([
      { $unwind: "$items" },
      { $match: { "items.actualWeightKg": { $ne: null } } },
      { $group: { _id: null, total: { $sum: "$items.actualWeightKg" } } },
    ]),
    CollectionRequest.aggregate<RecyclingSplitRow>([
      { $unwind: "$items" },
      { $match: { "items.recycling.processingStatus": "PROCESSED" } },
      {
        $group: {
          _id: null,
          recycled: { $sum: "$items.recycling.recyclableWeightKg" },
          nonRecycled: { $sum: "$items.recycling.nonRecyclableWeightKg" },
        },
      },
    ]),
    Payment.aggregate<RevenueTotalRow>([
      { $match: { status: "PAID" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    CollectionRequest.aggregate<MonthlyRequestRow>([
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          requests: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 12 },
    ]),
    Payment.aggregate<MonthlyRevenueRow>([
      { $match: { status: "PAID", paidAt: { $ne: null } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } },
          revenue: { $sum: "$amount" },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 12 },
    ]),
    CollectionRequest.aggregate<CategoryWeightRow>([
      { $unwind: "$items" },
      { $match: { "items.actualWeightKg": { $ne: null } } },
      {
        $group: {
          _id: "$items.categoryName",
          weightKg: { $sum: "$items.actualWeightKg" },
        },
      },
      { $sort: { weightKg: -1 } },
    ]),
    CollectionRequest.aggregate<AreaStatsRow>([
      {
        $addFields: {
          totalWeight: {
            $sum: {
              $map: {
                input: "$items",
                as: "item",
                in: { $ifNull: ["$$item.actualWeightKg", 0] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: "$serviceAreaId",
          requests: { $sum: 1 },
          weightKg: { $sum: "$totalWeight" },
        },
      },
      {
        $lookup: {
          from: "service_areas",
          localField: "_id",
          foreignField: "_id",
          as: "area",
        },
      },
      { $unwind: { path: "$area", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          areaName: { $ifNull: ["$area.name", "Unknown Area"] },
          city: { $ifNull: ["$area.city", ""] },
          requests: 1,
          weightKg: 1,
        },
      },
      { $sort: { requests: -1 } },
    ]),
    CollectionRequest.aggregate<CenterPerformanceRow>([
      { $unwind: "$items" },
      {
        $match: {
          "items.recycling.processingStatus": "PROCESSED",
          "items.recycling.recyclingCenterId": { $ne: null },
        },
      },
      {
        $group: {
          _id: "$items.recycling.recyclingCenterId",
          processedItems: { $sum: 1 },
          recycledWeightKg: { $sum: "$items.recycling.recyclableWeightKg" },
        },
      },
      {
        $lookup: {
          from: "recycling_centers",
          localField: "_id",
          foreignField: "_id",
          as: "center",
        },
      },
      { $unwind: { path: "$center", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          centerName: { $ifNull: ["$center.name", "Unknown Center"] },
          city: { $ifNull: ["$center.city", ""] },
          processedItems: 1,
          recycledWeightKg: 1,
        },
      },
      { $sort: { recycledWeightKg: -1 } },
    ]),
  ]);

  const statusMap = new Map<string, number>();
  let totalRequests = 0;
  for (const row of statusRows) {
    statusMap.set(row._id, row.count);
    totalRequests += row.count;
  }

  const pendingRequests =
    (statusMap.get("REQUESTED") ?? 0) +
    (statusMap.get("APPROVED") ?? 0) +
    (statusMap.get("AWAITING_PAYMENT") ?? 0);
  const scheduledRequests = statusMap.get("SCHEDULED") ?? 0;
  const completedRequests = statusMap.get("COMPLETED") ?? 0;

  const monthlyMap = new Map<string, { month: string; requests: number; revenue: number }>();
  for (const row of monthlyRequestRows) {
    monthlyMap.set(row._id, { month: row._id, requests: row.requests, revenue: 0 });
  }
  for (const row of monthlyRevenueRows) {
    const existing = monthlyMap.get(row._id) ?? {
      month: row._id,
      requests: 0,
      revenue: 0,
    };
    existing.revenue = round2(row.revenue);
    monthlyMap.set(row._id, existing);
  }
  const monthlyTrends = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month),
  );

  const recycledTotal = round2(recyclingSplitRows[0]?.recycled ?? 0);
  const nonRecycledTotal = round2(recyclingSplitRows[0]?.nonRecycled ?? 0);

  return {
    summary: {
      totalCustomers,
      totalOperators,
      totalRequests,
      pendingRequests,
      scheduledRequests,
      completedRequests,
      totalWasteCollected: round2(weightTotalRows[0]?.total ?? 0),
      totalRecycledWaste: recycledTotal,
      totalRevenue: round2(revenueTotalRows[0]?.total ?? 0),
    },
    monthlyTrends,
    categoryWaste: categoryWasteRows.map((row) => ({
      category: row._id,
      weightKg: round2(row.weightKg),
    })),
    recycledVsNonRecycled: [
      { name: "Recycled", value: recycledTotal },
      { name: "Non-Recycled", value: nonRecycledTotal },
    ],
    areaStats: areaStatsRows.map((row) => ({
      area: row.city ? `${row.areaName}, ${row.city}` : row.areaName,
      requests: row.requests,
      weightKg: round2(row.weightKg),
    })),
    recyclingCenterPerformance: centerPerfRows.map((row) => ({
      center: row.centerName,
      processedItems: row.processedItems,
      recycledWeightKg: round2(row.recycledWeightKg),
    })),
    statusDistribution: statusRows.map((row) => ({
      status: row._id,
      count: row.count,
    })),
  };
}
