export async function requireOk(response, product) {
  if (!response.ok) {
    const status = response.status;
    const message = status === 401 || status === 403
      ? `${product}: access denied (${status}). Check the user's permissions, the app scopes and that DriftSignal is installed on both products.`
      : `${product}: HTTP ${status}. See the Forge logs.`;
    const error = new Error(message);
    error.status = status;
    throw error;
  }
  return response.json();
}
