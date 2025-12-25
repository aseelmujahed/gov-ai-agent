type CreateAppointmentInput = {
  serviceId: string;
  date: string; // ISO
};

export async function createAppointment(
  baseUrl: string,
  payload: CreateAppointmentInput,
  token: string
) {
  const res = await fetch(`${baseUrl}/appointments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Create appointment failed: ${res.status} ${err}`);
  }

  return res.json();
}
