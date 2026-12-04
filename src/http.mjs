export async function requireOk(response, product) {
  if (!response.ok) {
    const status = response.status;
    const message = status === 401 || status === 403
      ? `${product}: accès refusé (${status}). Vérifie les droits utilisateur, les scopes et l'installation de DriftSignal sur les deux produits.`
      : `${product}: API HTTP ${status}. Consulte les logs Forge.`;
    const error = new Error(message);
    error.status = status;
    throw error;
  }
  return response.json();
}
