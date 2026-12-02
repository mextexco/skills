// expo-notifications が自動で付ける iOS のプッシュ通知権限(aps-environment)を外す。
// このアプリはローカル通知しか使わないので不要。外すと無料の Apple ID(Personal Team)でも署名できる。
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function withoutPushEntitlement(config) {
  return withEntitlementsPlist(config, (cfg) => {
    delete cfg.modResults['aps-environment'];
    return cfg;
  });
};
