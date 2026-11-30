#!/bin/sh
# Stops a Docker install on a server below Auvyra's minimum: 2 GB of memory, 2 CPU cores and a 20 GB
# disk. Smaller servers run out of memory partway through the build, so it's refused before it starts.
# Run as the first step of the Dockerfile. It reads the server itself: a build sees the host's memory,
# its CPUs, and the disk Docker keeps its images on.
#
# A server sold as 2 GB reports a little less, because the kernel keeps some for itself, and a 20 GB
# disk shows a little less once it's formatted. So the limits below leave room for that.
set -eu

MIN_MEMORY_KB=1887437   # 1.8 GiB: what a 2 GB server reports
MIN_CPUS=2
MIN_DISK_KB=18874368    # 18 GiB: what a 20 GB disk reports once formatted

memory_kb=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo 2>/dev/null || true)
cpus=$(nproc 2>/dev/null || true)
# Counted from the right: the disk's name can have spaces in it, where it's mounted ("/") can't.
disk_kb=$(df -Pk / 2>/dev/null | awk 'NR == 2 { print $(NF - 4) }' || true)

# A figure that can't be read is left out, rather than turning a server away by mistake.
known() { case "$1" in ''|*[!0-9]*) return 1 ;; esac; }
gb() { awk -v kb="$1" 'BEGIN { printf "%.1f", kb / 1048576 }'; }

problems=""
! known "$memory_kb" || [ "$memory_kb" -ge "$MIN_MEMORY_KB" ] || problems="$problems
  - Memory: this server has $(gb "$memory_kb") GB. Auvyra needs at least 2 GB."
! known "$cpus" || [ "$cpus" -ge "$MIN_CPUS" ] || problems="$problems
  - CPU cores: this server has $cpus. Auvyra needs at least 2."
! known "$disk_kb" || [ "$disk_kb" -ge "$MIN_DISK_KB" ] || problems="$problems
  - Disk: this server's disk is $(gb "$disk_kb") GB. Auvyra needs at least 20 GB."

if [ -n "$problems" ]; then
  cat >&2 <<EOF

This server is too small to run Auvyra.
$problems

Move to a bigger server, or resize this one, and run the install again.
Nothing has been installed. See https://docs.auvyra.org/getting-started/requirements

EOF
  exit 1
fi

echo "This server meets Auvyra's minimum of 2 GB of memory, 2 CPU cores and a 20 GB disk."
