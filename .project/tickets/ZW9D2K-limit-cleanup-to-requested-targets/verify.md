# Limit cleanup to requested targets

## Verify Checklist

- Targeted tests passed on the local branch. 59 script tests passed. ESLint and all five generated surface checks passed.
- PR scope matches the ticket. No new dependencies.
- Ran the script in preview and --yes modes with mock process tools for implicit, port, pattern and combined targets. Only the template hash changed in the lifecycle manifest.
- Full repository checks are tracked on the pull request.
