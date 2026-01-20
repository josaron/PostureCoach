import { NextRequest, NextResponse } from "next/server";

/**
 * POST /api/license/validate
 * 
 * Validates a license key with Lemon Squeezy's API.
 * This endpoint keeps the API key secure on the server side.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { licenseKey } = body;

    if (!licenseKey || typeof licenseKey !== "string") {
      return NextResponse.json(
        { valid: false, error: "License key is required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.LEMONSQUEEZY_API_KEY;
    if (!apiKey) {
      console.error("LEMONSQUEEZY_API_KEY is not configured");
      return NextResponse.json(
        { valid: false, error: "License validation is not configured" },
        { status: 500 }
      );
    }

    // Validate the license key with Lemon Squeezy
    const response = await fetch(
      "https://api.lemonsqueezy.com/v1/licenses/validate",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          license_key: licenseKey,
          instance_name: "PostureCoach Web App",
        }),
      }
    );

    const data = await response.json();

    // Handle validation response
    if (data.valid) {
      const licenseKeyData = data.license_key;
      const meta = data.meta;

      return NextResponse.json({
        valid: true,
        licenseKey: {
          key: licenseKeyData.key,
          status: licenseKeyData.status,
          activationLimit: licenseKeyData.activation_limit,
          activationsCount: licenseKeyData.activations_count,
          expiresAt: licenseKeyData.expires_at,
        },
        subscription: meta?.subscription_id
          ? {
              status: "active",
              renewsAt: null,
              endsAt: null,
              productName: meta.product_name || "PostureCoach Pro",
              variantName: meta.variant_name || "Subscription",
            }
          : undefined,
        customer: meta?.customer_email
          ? {
              email: meta.customer_email,
              name: meta.customer_name || "",
            }
          : undefined,
      });
    }

    // License is not valid
    return NextResponse.json({
      valid: false,
      error: data.error || "Invalid license key",
    });
  } catch (error) {
    console.error("License validation error:", error);
    return NextResponse.json(
      { valid: false, error: "Failed to validate license" },
      { status: 500 }
    );
  }
}
