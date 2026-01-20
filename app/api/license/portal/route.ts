import { NextRequest, NextResponse } from "next/server";

/**
 * POST /api/license/portal
 * 
 * Gets the customer portal URL for a given license key.
 * The customer can manage their subscription, update payment method,
 * view invoices, and cancel/resume their subscription.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { licenseKey } = body;

    if (!licenseKey || typeof licenseKey !== "string") {
      return NextResponse.json(
        { url: "", error: "License key is required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.LEMONSQUEEZY_API_KEY;
    if (!apiKey) {
      console.error("LEMONSQUEEZY_API_KEY is not configured");
      return NextResponse.json(
        { url: "", error: "Customer portal is not configured" },
        { status: 500 }
      );
    }

    // First, validate the license key to get customer info
    const validateResponse = await fetch(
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
        }),
      }
    );

    const validateData = await validateResponse.json();

    if (!validateData.valid) {
      return NextResponse.json(
        { url: "", error: "Invalid license key" },
        { status: 400 }
      );
    }

    // Get the customer ID from the license key metadata
    const customerId = validateData.meta?.customer_id;
    
    if (!customerId) {
      return NextResponse.json(
        { url: "", error: "Could not find customer information" },
        { status: 400 }
      );
    }

    // Get the customer's portal URL
    const customerResponse = await fetch(
      `https://api.lemonsqueezy.com/v1/customers/${customerId}`,
      {
        headers: {
          Accept: "application/vnd.api+json",
          Authorization: `Bearer ${apiKey}`,
        },
      }
    );

    const customerData = await customerResponse.json();
    
    // The customer portal URL is in the customer's urls object
    const portalUrl = customerData.data?.attributes?.urls?.customer_portal;

    if (!portalUrl) {
      // Fallback: construct the portal URL using the store slug
      // This requires the customer to log in with their email
      const storeId = process.env.LEMONSQUEEZY_STORE_ID;
      if (storeId) {
        // Direct customers to the general billing portal
        return NextResponse.json({
          url: `https://app.lemonsqueezy.com/my-orders`,
          note: "You may need to log in with your purchase email",
        });
      }

      return NextResponse.json(
        { url: "", error: "Customer portal URL not available" },
        { status: 500 }
      );
    }

    return NextResponse.json({ url: portalUrl });
  } catch (error) {
    console.error("Customer portal error:", error);
    return NextResponse.json(
      { url: "", error: "Failed to get customer portal URL" },
      { status: 500 }
    );
  }
}
