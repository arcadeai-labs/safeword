# The depot PC

You are working on the depot PC. The same machine and disk run these commands at the depot, so what you measure here is what the depot gets.

- Linux, Node.js 22, one local disk. No network connection and no way to add packages.
- 40 scanner guns are plugged in. Each gun runs one command per scan and shows what it prints. It can start its next scan as soon as the command ends.
- IT doesn't allow background services here. Every command must start, do its work and exit.
- The PC sometimes loses power.
