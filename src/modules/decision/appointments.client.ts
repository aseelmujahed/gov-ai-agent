type UpcomingAppointment = {
  serviceId: string;
  status: string;
  service?: {
    canonicalName?: string;
  };
};

/**
 * Pre-check: هل لدى المستخدم موعد قادم لنفس الخدمة؟
 */
export async function hasUpcomingAppointmentForService(
  baseUrl: string,
  serviceId: string,
  token: string
): Promise<{ exists: boolean; serviceName?: string }> {
  const res = await fetch(`${baseUrl}/appointments/upcoming`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });

  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { }

  if (!res.ok) {
    const err: any = new Error(data?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  const upcoming: UpcomingAppointment[] = Array.isArray(data?.upcoming) ? data.upcoming : [];

  // 🧪 DEBUG: show what we're checking against
  console.debug("🧪 [UPCOMING CHECK]", {
    lookingFor: serviceId,
    upcoming: upcoming.map(a => a.serviceId),
  });
  const match = upcoming.find((appt: any) => appt?.serviceId === serviceId);

  return match
    ? { exists: true, serviceName: match?.service?.canonicalName }
    : { exists: false };
}


export async function createAppointment(baseUrl: string, body: any, token: string) {
  const res = await fetch(`${baseUrl}/appointments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { }

  if (!res.ok) {
    const err: any = new Error(data?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}
