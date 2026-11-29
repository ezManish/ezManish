const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const USERNAME = 'ezManish';
const readmePath = path.join(__dirname, '..', '..', 'README.md');

function truncate(str, max = 68) {
  const singleLine = str.split('\n')[0].trim();
  return singleLine.length > max ? singleLine.slice(0, max - 1) + '…' : singleLine;
}

async function fetchGitHubActivity() {
  const headers = {
    'User-Agent': `${USERNAME}-activity-bot`,
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const res = await fetch(`https://api.github.com/users/${USERNAME}/events/public?per_page=30`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`GitHub API responded with ${res.status}`);
  }

  const events = await res.json();
  const entries = [];

  for (const event of events) {
    if (entries.length >= 5) break;
    const date = event.created_at ? event.created_at.slice(0, 10) : '';
    const repo = event.repo ? event.repo.name.replace(`${USERNAME}/`, '') : '';

    if (event.type === 'PushEvent' && event.payload && Array.isArray(event.payload.commits)) {
      for (const commit of [...event.payload.commits].reverse()) {
        if (entries.length >= 5) break;
        const msg = commit.message ? commit.message.split('\n')[0].trim() : '';
        if (!msg || msg.startsWith('chore: update system activity logs')) continue;
        entries.push(`${date} - [${repo}] ${truncate(msg, 56)}`);
      }
    } else if (event.type === 'PullRequestEvent' && event.payload && event.payload.pull_request) {
      const action = event.payload.action;
      const title = event.payload.pull_request.title || '';
      entries.push(`${date} - [${repo}] PR ${action}: ${truncate(title, 48)}`);
    } else if (event.type === 'CreateEvent' && event.payload && event.payload.ref_type === 'repository') {
      entries.push(`${date} - Created repository ${repo}`);
    }
  }

  return entries;
}

function getLocalGitFallback() {
  const gitLog = execSync(
    'git log -n 5 --grep="chore: update system activity logs" --invert-grep --pretty=format:"%ad - %s" --date=short'
  )
    .toString()
    .trim();
  return gitLog ? gitLog.split('\n') : [];
}

async function main() {
  let entries = [];
  try {
    entries = await fetchGitHubActivity();
  } catch (err) {
    console.warn('GitHub API fetch failed, falling back to local git log:', err.message);
  }

  if (entries.length === 0) {
    entries = getLocalGitFallback();
  }

  const formattedCommits =
    entries.length === 0
      ? ['      <span style="color: #888888;">"No recent activity found."</span>']
      : entries.map((entry, index) => {
          const escaped = entry.replace(/"/g, '\\"');
          const isLast = index === entries.length - 1;
          return `      <span style="color: #ce9178;">"${escaped}"</span>${isLast ? '' : ','}`;
        });

  const replacementContent = formattedCommits.join('\n');

  if (!fs.existsSync(readmePath)) {
    console.error('README.md not found at path:', readmePath);
    process.exit(1);
  }

  let readmeContent = fs.readFileSync(readmePath, 'utf8');
  const regex = /(<!-- START_SECTION:activity -->\r?\n)([\s\S]*?)(\r?\n\s*<!-- END_SECTION:activity -->)/;

  if (regex.test(readmeContent)) {
    readmeContent = readmeContent.replace(regex, `$1${replacementContent}$3`);
    fs.writeFileSync(readmePath, readmeContent, 'utf8');
    console.log('Successfully updated README.md system activity telemetry.');
  } else {
    console.error('Placeholder markers <!-- START_SECTION:activity --> not found in README.md.');
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('Error running update-activity script:', error);
  process.exit(1);
});
