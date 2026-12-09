#!/bin/bash
# Run every test before shipping. Usage: bash qa/run-all.sh   (exit code 0 only if all pass)
cd "$(dirname "$0")";fail=0;mkdir -p /tmp/qa-logs
for t in fees fees-ui moves preview record dividends drag-dash drag; do (timeout 1500 node $t.test.mjs > /tmp/qa-logs/$t.log 2>&1; echo $? > /tmp/qa-logs/$t.rc) & done; wait
for t in fees fees-ui moves preview record dividends drag-dash drag; do rc=$(cat /tmp/qa-logs/$t.rc);if [ "$rc" = "0" ];then echo "PASS $t";else echo "FAIL $t";grep FAIL /tmp/qa-logs/$t.log|head -5;fail=1;fi;done
exit $fail
