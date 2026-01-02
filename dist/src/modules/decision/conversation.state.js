const store = new Map();
export function getContext(senderId) {
    if (!store.has(senderId)) {
        store.set(senderId, {
            stage: "SERVICE",
            inquiryMode: "NONE",
        });
    }
    return store.get(senderId);
}
export function updateContext(senderId, ctx) {
    const current = getContext(senderId);
    store.set(senderId, { ...current, ...ctx });
}
export function resetContext(senderId) {
    store.delete(senderId);
}
