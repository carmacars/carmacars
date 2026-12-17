# REQ-288: is the build the server runs the one this deploy shipped? Sourced by web-vps.sh; no side effect on its own.
#   build_verdict <shipped> <running> <rolled_back_from>
# prints one line and returns 0 when the running build is the shipped one, 1 when it is not. A running build that is not the
# shipped one means the site went back to an older build (or the deploy never took): the report says which.
build_verdict() {
  local shipped="$1" running="$2" back="${3:-}"
  if [ -z "$running" ]; then echo "no build is running (the website container is missing)"; return 1; fi
  if [ "$running" = "$shipped" ]; then echo "running $running, the build this deploy shipped"; return 0; fi
  if [ -n "$back" ]; then echo "running $running, NOT $shipped: the site went back from $back to the earlier build"; return 1; fi
  echo "running $running, NOT $shipped: the shipped build is not the one running"; return 1
}
