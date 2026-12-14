/** Guides and attempts are read from data/ at request time, so ship them with the server. */
export default { outputFileTracingIncludes: { "/*": ["./data/*.json", "./data/guides/*.json", "./data/attempts/*.json"] } };
