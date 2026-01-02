// decision/service.api.ts
export async function fetchServiceById(baseUrl, serviceId) {
    const url = `${baseUrl}/services/${serviceId}`;
    const res = await fetch(url);
    if (!res.ok) {
        console.error("Failed to fetch service", res.status);
        return null;
    }
    return res.json();
}
