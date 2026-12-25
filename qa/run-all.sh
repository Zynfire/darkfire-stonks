#!/bin/bash
# Run every test before shipping. Usage: bash qa/run-all.sh   (exit code 0 only if all pass)
# Two batches, so timing-sensitive touch tests don't run on a busy machine.
cd "$(dirname "$0")";fail=0;mkdir -p /tmp/qa-logs
run(){ for t in "$@"; do (timeout 1500 node $t.test.mjs > /tmp/qa-logs/$t.log 2>&1; echo $? > /tmp/qa-logs/$t.rc) & done; wait; }
run fees fees-ui moves preview record
run dividends drag-dash cut wdall close
run spare chart logkey log race ole
run modelrace  # draws charts while the page loads: runs alone
run holdings public projection fundchart movehist
run cards  # clicks through menus on a live-updating page: runs alone
run drag   # timing-sensitive touch test: runs alone
for t in fees fees-ui moves preview record dividends drag-dash drag cut wdall spare chart logkey log close race ole modelrace holdings public projection cards fundchart movehist; do rc=$(cat /tmp/qa-logs/$t.rc);if [ "$rc" = "0" ];then echo "PASS $t";else echo "FAIL $t";grep FAIL /tmp/qa-logs/$t.log|head -5;fail=1;fi;done
exit $fail
