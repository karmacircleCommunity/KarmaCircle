# Fork and clone KarmaCircle

1. Create a fork from the [KarmaCircle repository](https://github.com/karmacircleCommunity/KarmaCircle).
2. Clone your fork, replacing `YOUR-GITHUB-NAME` with your GitHub account name:

```bash
git clone https://github.com/YOUR-GITHUB-NAME/KarmaCircle.git
```

```bash
cd KarmaCircle
```

3. Add the original repository as `upstream`, so you can fetch updates:

```bash
git remote add upstream https://github.com/karmacircleCommunity/KarmaCircle.git
```

4. Fetch the latest changes before starting assigned work:

```bash
git fetch upstream
```

5. Read [CONTRIBUTING.md](../CONTRIBUTING.md), then follow the [local development guide](./LocalDevSetup.md).

Keep your fork in sync with the `main` branch.
