# Automatic deploy

`deploy.sh` (repo root) pulls the newest `main` from the fork and rebuilds the `web` and
`health-hub` containers. It is idempotent and lock-guarded, so it can run on a timer: an
unchanged commit exits 0 at once.

The systemd user timer in this folder runs it every two minutes, so every push to
`fork main` reaches the site (here: `https://pop-os.tail94eb9d.ts.net/#/health-hub`, served by
Tailscale serve from `127.0.0.1:8080`) on its own.

## Install on the host

```bash
loginctl enable-linger "$USER"     # keep the timer running without a login
mkdir -p ~/.config/systemd/user
cp deploy/opengym-deploy.service deploy/opengym-deploy.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now opengym-deploy.timer
```

Check it:

```bash
systemctl --user list-timers opengym-deploy.timer
journalctl --user -u opengym-deploy.service -n 30
./deploy.sh                       # one manual run, same behaviour
DEPLOY_FORCE=1 ./deploy.sh         # rebuild even when already deployed
```

The SSH key must be reachable for `git fetch` (the unit passes
`SSH_AUTH_SOCK=/run/user/1000/gcr/ssh`). Without it, the script still deploys the local
checkout, so a push made on this machine works too.

The checkout must stay clean: the script refuses to pull over uncommitted changes.
