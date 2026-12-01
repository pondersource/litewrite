const Backbone = require('backbone')
const _ = require('underscore')
const lang = require('../translations')

const DeleteView = Backbone.View.extend({
  el: '#delete',

  initialize: function (options) {
    _.bindAll(this, 'render')
    this.confirmDelete = options.confirmDelete || (message => window.confirm(message))
    this.model.on('change:content', this.render)
    this.$el.text(lang.delete)
    this.render()
  },

  events: {
    click: 'delete'
  },

  render: function () {
    this.$el.toggleClass('hide', this.model.get('content') === '')
  },

  delete: async function () {
    const id = this.model.id
    if (!await this.confirmDelete(lang.confirmDelete) || this.model.id !== id) return

    this.model.set({
      content: '',
      cursorPos: 0
    })
    this.trigger('delete')
  }

})

module.exports = DeleteView
