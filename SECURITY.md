# Deployment and privacy

- Keep provider keys, OAuth credentials, the database URL and the JWT signing secret on the server. Only the public API URL belongs in the browser configuration. Use separate credentials for development and production.
- Serve the application and API over HTTPS. Set `FRONTEND_URL` to the exact trusted frontend origins. Configure `TRUST_PROXY` only for a known proxy chain. Use the default same-site cookie setting when possible.
- Use a dedicated PostgreSQL role and protect uploads, database files, backups and logs. Keep runtime directories outside any static web root. Restrict outbound network access to protect internal services when accepting URL imports.
- Questions, relevant document content and images may be sent to configured model or search providers. Review their data handling and set account spending limits before opening access. Application quotas are per server process.
- Treat board and media links as public to anyone who has the URL. Review content before sharing. Removing a board link does not recall downloads, cached copies or previously shared media URLs.

## Before publishing a change

Check the staged files with `git diff --cached --stat`. Run `gitleaks git --staged --redact` before committing and `gitleaks git --redact` before pushing. Run `npm audit` in both package directories.

If a credential is exposed, revoke it at the provider and replace it in your secret store. Review usage and remove the exposed value from any affected history before publication.

Please report sensitive findings privately to the maintainer. Omit credentials, private documents and personal information from public issues.
